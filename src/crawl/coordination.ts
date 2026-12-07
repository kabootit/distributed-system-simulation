/**
 * The coordination group as a model (ADR-0006). It holds the few values that need agreement: each
 * shard's lease, as a fencing token that only increases, and the completion watermark. It answers
 * only while a majority of its members is online. No consensus protocol runs: the model stands for
 * what one guarantees, a single agreed sequence of grants.
 */
import { hashPrefix, hashSlot } from "../corpus/hash.ts";
import type { Group } from "./types/coordination.ts";

const MEMBER_SALT = 0x67727570;

/** A group of `size` distinct member nodes, drawn by hash from `nodes` nodes. */
export function createGroup(seed: number, size: number, nodes: number, shards: number): Group {
  const prefix = hashPrefix(seed, 0, MEMBER_SALT);
  const members = new Set<number>();
  // A loop: draws continue until `size` distinct members exist.
  for (let slot = 0; members.size < Math.min(size, nodes); slot++) {
    members.add(hashSlot(prefix, slot) % nodes);
  }
  return {
    members: Uint32Array.from(members),
    tokens: new Uint32Array(shards),
    completedAt: undefined,
    quietFrom: new Float64Array(shards).fill(Infinity),
    quietTo: new Float64Array(shards).fill(-1),
    lastReceived: new Float64Array(shards),
    lastDone: new Float64Array(shards),
  };
}

/**
 * A shard's report from snapshot round `round` reaches the group: how many URLs it has pending or
 * leased (`busy`), and its two counters, which only increase. An idle report with the counters of
 * the shard's last report extends its quiet interval: nothing arrived and nothing finished in
 * between, so the shard was idle throughout, any spell without an owner included. Any other
 * report starts the interval again, or ends it when the shard is busy.
 */
export function noteReport(
  group: Group,
  shard: number,
  round: number,
  busy: number,
  received: number,
  done: number,
): void {
  const idle = busy === 0;
  const still = idle && group.quietFrom[shard] !== Infinity &&
    received === group.lastReceived[shard] && done === group.lastDone[shard];
  if (!still) group.quietFrom[shard] = idle ? round : Infinity;
  group.quietTo[shard] = round;
  group.lastReceived[shard] = received;
  group.lastDone[shard] = done;
}

/**
 * Whether every shard's quiet interval covers one common instant: the latest start among them
 * comes strictly before the earliest end. Every shard was then idle at that instant, and with no
 * batch leased anywhere, no link was in flight. One idle report per shard is not enough: reports
 * of one round are read at different moments, and a link can arrive between two of them.
 */
export function allQuiet(group: Group): boolean {
  const latestStart = group.quietFrom.reduce((a, b) => Math.max(a, b), 0);
  const earliestEnd = group.quietTo.reduce((a, b) => Math.min(a, b), Infinity);
  return latestStart < earliestEnd;
}

/** Whether more than half the members are online, so the group can answer. */
export function hasMajority(group: Group, online: Uint8Array): boolean {
  const up = group.members.reduce((count, member) => count + online[member], 0);
  return 2 * up > group.members.length;
}

/** Grant a shard's lease to a new owner: the shard's next fencing token. */
export function grant(group: Group, shard: number): number {
  return ++group.tokens[shard];
}

/** Whether a write carrying `token` comes from the shard's current owner. */
export function accepts(group: Group, shard: number, token: number): boolean {
  return token === group.tokens[shard];
}

/** Record the crawl's completion, once. */
export function complete(group: Group, time: number): void {
  group.completedAt ??= time;
}
