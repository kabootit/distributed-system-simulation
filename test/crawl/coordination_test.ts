import { strictEqual } from "node:assert/strict";
import {
  accepts,
  allQuiet,
  complete,
  createGroup,
  grant,
  hasMajority,
  noteReport,
} from "../../src/crawl/coordination.ts";

Deno.test("a group has its size in distinct members", () => {
  const group = createGroup(1, 5, 1_000, 8);
  strictEqual(new Set(group.members).size, 5);
  strictEqual(group.members.every((member) => member < 1_000), true);
  strictEqual(createGroup(1, 5, 3, 8).members.length, 3, "no more members than nodes");
});

Deno.test("the group answers only while more than half its members are online", () => {
  const group = createGroup(1, 5, 1_000, 8);
  const online = new Uint8Array(1_000).fill(1);
  strictEqual(hasMajority(group, online), true);
  group.members.slice(0, 2).forEach((member) => (online[member] = 0));
  strictEqual(hasMajority(group, online), true, "3 of 5 online");
  online[group.members[2]] = 0;
  strictEqual(hasMajority(group, online), false, "2 of 5 online");
});

Deno.test("each grant gives a shard a higher fencing token, and a stale token is rejected", () => {
  const group = createGroup(1, 5, 1_000, 8);
  const first = grant(group, 3);
  strictEqual(accepts(group, 3, first), true);
  const second = grant(group, 3);
  strictEqual(second > first, true);
  strictEqual(accepts(group, 3, first), false, "the old owner's writes are rejected");
  strictEqual(accepts(group, 3, second), true);
  strictEqual(accepts(group, 4, second), false, "tokens are per shard");
});

Deno.test("the completion watermark is written once", () => {
  const group = createGroup(1, 5, 1_000, 8);
  strictEqual(group.completedAt, undefined);
  complete(group, 500);
  complete(group, 900);
  strictEqual(group.completedAt, 500);
});

/** A group over three shards, with each listed report noted: [shard, round, busy, received, done]. */
function groupAfter(reports: number[][]): boolean {
  const group = createGroup(1, 5, 1_000, 3);
  reports.forEach(([shard, round, busy, received, done]) =>
    noteReport(group, shard, round, busy, received, done)
  );
  return allQuiet(group);
}

/** Every shard reports idle in a round, with the same counters each time. */
const idleRound = (round: number): number[][] => [0, 1, 2].map((shard) => [shard, round, 0, 10, 4]);

Deno.test("no report, or one idle report from every shard, is not a completion", () => {
  strictEqual(groupAfter([]), false);
  strictEqual(groupAfter(idleRound(1)), false);
});

Deno.test("two idle reports with unchanged counters from every shard are a completion", () => {
  strictEqual(groupAfter([...idleRound(1), ...idleRound(2)]), true);
});

Deno.test("a counter that moved, or a busy report, starts a shard's quiet interval again", () => {
  const received = [...idleRound(1), [0, 2, 0, 10, 4], [1, 2, 0, 11, 4], [2, 2, 0, 10, 4]];
  strictEqual(groupAfter(received), false, "shard 1 received a link between its reports");
  const finished = [...idleRound(1), [0, 2, 0, 10, 4], [1, 2, 0, 10, 5], [2, 2, 0, 10, 4]];
  strictEqual(groupAfter(finished), false, "shard 1 finished a URL between its reports");
  const busy = [...idleRound(1), [0, 2, 0, 10, 4], [1, 2, 3, 10, 4], [2, 2, 0, 10, 4]];
  strictEqual(groupAfter(busy), false, "shard 1 has URLs pending or leased");
  const settled = [...received, [0, 3, 0, 10, 4], [1, 3, 0, 11, 4], [2, 3, 0, 10, 4]];
  strictEqual(groupAfter(settled), true, "a round later every interval covers one instant");
});

Deno.test("a shard that stops reporting delays the completion until it reports again", () => {
  const others = [2, 3, 4].flatMap((round) => [[0, round, 0, 10, 4], [1, round, 0, 10, 4]]);
  const silent = [...idleRound(1), ...others];
  strictEqual(groupAfter(silent), false, "shard 2 last reported in round 1");
  strictEqual(groupAfter([...silent, [2, 5, 0, 10, 4]]), true, "its interval spans the silence");
  strictEqual(groupAfter([...silent, [2, 5, 0, 12, 4]]), false, "it received links meanwhile");
});

Deno.test("quiet intervals that share no instant are not a completion", () => {
  // Shard 0's counters move in round 3, so its interval starts there; shard 2 last reported in round 2.
  const reports = [
    ...idleRound(1),
    ...idleRound(2),
    [0, 3, 0, 12, 4],
    [1, 3, 0, 10, 4],
    [0, 4, 0, 12, 4],
    [1, 4, 0, 10, 4],
  ];
  strictEqual(groupAfter(reports), false, "shard 0 from round 3, shard 2 until round 2");
});
