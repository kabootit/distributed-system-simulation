/**
 * The crawl on the event queue (ADR-0005, ADR-0006, ADR-0007), sharing it with churn.
 *
 * - Every node is a worker for one home shard. An idle worker asks the shard's owner for work; the
 *   owner leases it a batch of pending URLs, shallowest first, or parks it until URLs arrive.
 * - The worker fetches each URL from website.com, judges the response and every link by the
 *   crawler's rules, and sends each followed link to the shard that owns it. It reports the batch
 *   done only after every link is acknowledged, so a link is never in flight from a finished batch.
 * - A batch whose lease runs out goes back to pending, so a worker that went offline costs a
 *   repeat fetch, never a lost URL (at-least-once).
 * - A shard whose owner stays offline past the shard lease gets a new owner from the coordination
 *   group, when the group has a majority online, after a modeled log replay.
 * - The group polls every shard for its counters and records completion on two snapshots in a row
 *   in which every shard is idle and no counter moved.
 */
import { hashPrefix, hashSlot } from "../corpus/hash.ts";
import { respond } from "../corpus/server.ts";
import type { Corpus } from "../corpus/types/assets.ts";
import { EventQueue } from "../sim/event_queue.ts";
import { CHURN_CODE, createFleet, DAY, SECOND, startChurn } from "../sim/fleet.ts";
import { MessagePool, networkDelay } from "../sim/network.ts";
import { createStream } from "../sim/random.ts";
import type { QueuedEvent } from "../sim/types/event_queue.ts";
import type { FleetConfig } from "../sim/types/fleet.ts";
import { DEFAULT_RULES, judgeLink, judgeResponse } from "./canonical.ts";
import { allQuiet, complete, createGroup, grant, hasMajority, noteReport } from "./coordination.ts";
import {
  createFrontier,
  finish,
  keyOf,
  lease,
  markFetched,
  offer,
  requeue,
  shardOf,
  urlOf,
} from "./frontier.ts";
import type { Verdict } from "./types/canonical.ts";
import type { Batch, CrawlConfig, CrawlEvent, CrawlStats } from "./types/crawl.ts";

/** The queue's numeric code for each crawl event, after churn's two. */
const KIND: Record<CrawlEvent, number> = {
  request: 2,
  batch: 3,
  fetched: 4,
  link: 5,
  ack: 6,
  links: 7,
  acks: 8,
  done: 9,
  expire: 10,
  park: 11,
  elect: 12,
  group: 13,
  activate: 14,
  tick: 15,
  poll: 16,
  report: 17,
};

const OWNER_SALT = 0x6f776e72;

/** The crawl ADRs' defaults at the target scale; each one is unvalidated against a real fleet. */
export const DEFAULT_CRAWL: CrawlConfig = {
  shards: 1_024,
  batchSize: 64,
  batchLease: 60 * SECOND,
  shardLease: 30 * SECOND,
  replayDelay: 10 * SECOND,
  groupSize: 5,
  snapshotEvery: 10 * SECOND,
  retryDelay: SECOND,
  parkTimeout: 30 * SECOND,
  eventMode: "batched",
  churn: true,
  timeLimit: DAY,
  rules: DEFAULT_RULES,
};

/** Run a crawl of `corpus` on a fleet, from the seed URL to the completion signal or the time limit. */
export function runCrawl(
  corpus: Corpus,
  fleetConfig: FleetConfig,
  config: CrawlConfig,
): CrawlStats {
  const started = performance.now();
  const n = fleetConfig.nodeCount;
  const shardCount = config.shards;
  const { rules } = config;
  const assets = corpus.layout.assetCount;
  const fleet = createFleet(fleetConfig);
  const online = fleet.online;
  const queue = new EventQueue(n);
  const churn = config.churn ? startChurn(fleet, fleetConfig, queue) : undefined;
  const network = createStream(fleetConfig.seed, "network");
  const frontier = createFrontier(corpus, shardCount);
  const group = createGroup(fleetConfig.seed, config.groupSize, n, shardCount);
  const pool = new MessagePool();

  // Each shard's ownership: its owner node, whether that owner is active, whether an election is
  // under way, when it went inactive, and the idle workers its owner remembers.
  const owner = new Int32Array(shardCount);
  const active = new Uint8Array(shardCount);
  const electing = new Uint8Array(shardCount);
  const inactiveSince = new Float64Array(shardCount);
  const waiting: number[][] = Array.from({ length: shardCount }, (): number[] => []);

  // Each worker: whether its shard has it parked, when its own park timer fires, the batch the
  // shard has leased to it, the batch it holds itself, and whether it restarted since it last asked.
  const parked = new Uint8Array(n);
  const parkUntil = new Float64Array(n);
  const leasedTo = new Int32Array(n).fill(-1);
  const holding = new Int32Array(n).fill(-1);
  const restarted = new Uint8Array(n);
  const batches = new Map<number, Batch>();
  let nextBatch = 0;

  // The group's termination snapshots: the round each shard was last polled in, and the report in
  // flight from each shard. The group keeps each shard's quiet interval (src/crawl/coordination.ts).
  let snapshot = 0;
  const polled = new Float64Array(shardCount);
  const reportBusy = new Float64Array(shardCount);
  const reportReceived = new Float64Array(shardCount);
  const reportDone = new Float64Array(shardCount);
  const reportSnapshot = new Float64Array(shardCount);

  const stats: CrawlStats = {
    completedAt: undefined,
    reachable: corpus.layout.reachable,
    assetsDone: 0,
    unfinished: 0,
    fetches: 0,
    duplicateFetches: 0,
    storedOther: 0,
    otherUrls: 0,
    deepestAsset: 0,
    outcomes: { stored: 0, redirect: 0, notFound: 0, serverError: 0, emptyPage: 0 },
    skips: { notWeb: 0, samePage: 0, offDomain: 0, query: 0, disallowed: 0, tooDeep: 0 },
    linksFound: 0,
    linksSent: 0,
    linksReceived: 0,
    linksNew: 0,
    linkResends: 0,
    batches: 0,
    batchesExpired: 0,
    unackedAtDone: 0,
    ownerChanges: 0,
    shardStall: 0,
    groupRetries: 0,
    messages: 0,
    events: 0,
    snapshots: 0,
    pendingPeak: 0,
    memoryBytes: 0,
    seconds: 0,
  };

  let now = 0;
  const delay = (): number => networkDelay(network);
  /** A fetch: the request to website.com and its response. */
  const fetchDelay = (): number => delay() + delay();
  const push = (after: number, kind: CrawlEvent, id: number): void =>
    queue.push(now + after, KIND[kind], id);

  /** The first online node in a shard's fixed order of owner candidates, or -1. */
  const ownerCandidate = (shard: number): number => {
    const prefix = hashPrefix(fleetConfig.seed, shard, OWNER_SALT);
    for (let slot = 0; slot < 4 * n; slot++) {
      const node = hashSlot(prefix, slot) % n;
      if (online[node] === 1) return node;
    }
    return -1;
  };

  /** A shard's owner lost its memory of parked workers; they ask again when their timers fire. */
  const forgetWaiting = (shard: number): void => {
    waiting[shard].forEach((worker) => (parked[worker] = 0));
    waiting[shard].length = 0;
  };

  /** Lease a batch to a worker, or park the worker when the shard has nothing pending. */
  const handOut = (shard: number, worker: number): void => {
    if (frontier.shards[shard].pendingCount === 0) {
      if (parked[worker] === 0) {
        parked[worker] = 1;
        waiting[shard].push(worker);
      }
      parkUntil[worker] = now + config.parkTimeout;
      push(config.parkTimeout, "park", worker);
      return;
    }
    const batch: Batch = {
      id: nextBatch++,
      shard,
      worker,
      keys: [],
      depths: [],
      next: 0,
      fetchedAll: false,
      outstanding: 0,
      doneSent: false,
      expired: false,
      abandoned: false,
      linkKeys: [],
      linkDepths: [],
      fetchStart: 0,
      fetchEnd: 0,
    };
    lease(frontier, shard, config.batchSize, batch.keys, batch.depths);
    batches.set(batch.id, batch);
    leasedTo[worker] = batch.id;
    parked[worker] = 0;
    stats.batches++;
    stats.messages++;
    push(delay(), "batch", batch.id);
    push(config.batchLease, "expire", batch.id);
  };

  /** Give pending URLs to parked workers. */
  const wake = (shard: number): void => {
    const list = waiting[shard];
    while (frontier.shards[shard].pendingCount > 0 && list.length > 0) {
      const worker = list.pop()!;
      if (parked[worker] === 0) continue;
      parked[worker] = 0;
      if (online[worker] === 1 && holding[worker] === -1 && leasedTo[worker] === -1) {
        handOut(shard, worker);
      }
    }
  };

  /** A batch's lease ran out: its URLs go back to pending. Waits while the shard has no owner. */
  const expire = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined || batch.expired) return;
    if (active[batch.shard] === 0) {
      push(config.retryDelay, "expire", id);
      return;
    }
    batch.expired = true;
    stats.batchesExpired++;
    batch.keys.forEach((key, i) => requeue(frontier, batch.shard, key, batch.depths[i]));
    if (leasedTo[batch.worker] === id) leasedTo[batch.worker] = -1;
    if (batch.abandoned) batches.delete(id);
    wake(batch.shard);
  };

  /** A worker asks its home shard for work. */
  const request = (worker: number): void => {
    if (online[worker] === 0 || holding[worker] !== -1) return;
    const shard = worker % shardCount;
    if (active[shard] === 0) {
      push(config.retryDelay + delay(), "request", worker);
      return;
    }
    if (restarted[worker] === 1) {
      // The worker came back with nothing in hand, so any batch leased to it goes back at once.
      restarted[worker] = 0;
      if (leasedTo[worker] !== -1) expire(leasedTo[worker]);
    }
    if (leasedTo[worker] === -1) handOut(shard, worker);
  };

  /** A worker's own park timer: ask again, in case its shard's owner forgot it. */
  const park = (worker: number): void => {
    const idle = online[worker] === 1 && holding[worker] === -1 && leasedTo[worker] === -1;
    if (now === parkUntil[worker] && idle) push(delay(), "request", worker);
  };

  /** A batch arrives at its worker, which starts fetching. */
  const batchArrives = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined) return;
    const worker = batch.worker;
    if (batch.expired || online[worker] === 0 || holding[worker] !== -1) {
      if (batch.expired) batches.delete(id);
      return;
    }
    holding[worker] = id;
    const wait = config.eventMode === "perLink"
      ? fetchDelay()
      : batch.keys.reduce((sum) => sum + fetchDelay(), 0);
    batch.fetchStart = now;
    batch.fetchEnd = now + wait;
    push(wait, "fetched", id);
  };

  /**
   * `batched` mode: a worker went offline partway through its batch's fetches. One event stands
   * for all of them, so the fetches it had made by now are counted here: the URLs it reached
   * count as fetched once, and as duplicates when another worker fetches them again.
   */
  const countFetchesSoFar = (batch: Batch): void => {
    if (config.eventMode === "perLink" || batch.fetchedAll || batch.fetchEnd === 0) return;
    const share = (now - batch.fetchStart) / (batch.fetchEnd - batch.fetchStart);
    batch.keys.slice(0, Math.floor(share * batch.keys.length)).forEach((key) => {
      stats.fetches++;
      if (markFetched(frontier, key)) stats.duplicateFetches++;
    });
  };

  /** The worker sends a followed link toward the shard that owns it. */
  const emit = (batch: Batch, verdict: Verdict, depth: number): void => {
    if (!verdict.follow) {
      stats.skips[verdict.reason]++;
      return;
    }
    const key = keyOf(frontier, verdict.url);
    stats.linksSent++;
    if (config.eventMode === "perLink") {
      batch.outstanding++;
      push(delay(), "link", pool.put(key, depth, batch.id));
    } else {
      batch.linkKeys.push(key);
      batch.linkDepths.push(depth);
    }
  };

  /** The worker fetches one URL of its batch, judges the response and sends on its links. */
  const fetchOne = (batch: Batch, i: number): void => {
    const key = batch.keys[i];
    const depth = batch.depths[i];
    const url = urlOf(frontier, key);
    stats.fetches++;
    if (markFetched(frontier, key)) stats.duplicateFetches++;
    const response = respond(corpus, url);
    const judgment = judgeResponse(response, url, depth, rules);
    stats.outcomes[judgment.outcome]++;
    if (judgment.outcome === "stored") {
      if (response.assetId === undefined) stats.storedOther++;
      else stats.deepestAsset = Math.max(stats.deepestAsset, depth);
      stats.linksFound += response.links.length;
      response.links.forEach((link) =>
        emit(batch, judgeLink(link.href, url, depth + 1, rules), depth + 1)
      );
    } else if (judgment.next !== undefined) {
      emit(batch, judgment.next, depth + 1);
    }
  };

  /** The worker reports its batch done, once every URL is fetched and every link acknowledged. */
  const maybeDone = (batch: Batch): void => {
    if (batch.fetchedAll && batch.outstanding === 0 && !batch.doneSent) {
      batch.doneSent = true;
      push(delay(), "done", batch.id);
    }
  };

  /** A fetch finishes: in `perLink` mode one URL at a time, in `batched` mode the whole batch. */
  const fetched = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined || batch.abandoned) return;
    if (config.eventMode === "perLink") {
      fetchOne(batch, batch.next++);
      if (batch.next < batch.keys.length) {
        push(fetchDelay(), "fetched", id);
        return;
      }
    } else {
      batch.keys.forEach((_, i) => fetchOne(batch, i));
    }
    batch.fetchedAll = true;
    if (batch.linkKeys.length > 0) push(delay(), "links", id);
    else maybeDone(batch);
  };

  /** A link reaches its shard: new URLs join the pending queue. Returns whether it was new. */
  const deliver = (key: number, depth: number): boolean => {
    stats.messages += 2;
    const fresh = offer(frontier, key, depth);
    if (fresh) stats.linksNew++;
    return fresh;
  };

  /** `perLink` mode: one link arrives. A shard with no owner loses it, and the worker sends again. */
  const link = (slot: number): void => {
    const key = pool.a(slot);
    const depth = pool.b(slot);
    const id = pool.c(slot);
    const shard = shardOf(frontier, key);
    if (active[shard] === 0) {
      const batch = batches.get(id);
      if (batch !== undefined && !batch.abandoned) {
        stats.linkResends++;
        push(config.retryDelay + delay(), "link", slot);
      } else {
        pool.release(slot);
      }
      return;
    }
    pool.release(slot);
    if (deliver(key, depth)) wake(shard);
    push(delay(), "ack", id);
  };

  /** `perLink` mode: one acknowledgment reaches the worker. */
  const ack = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined || batch.abandoned) return;
    batch.outstanding--;
    maybeDone(batch);
  };

  /** `batched` mode: all of a batch's links arrive; those for a shard with no owner wait. */
  const links = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined || batch.abandoned) return;
    const touched = new Set<number>();
    let kept = 0;
    batch.linkKeys.forEach((key, i) => {
      const shard = shardOf(frontier, key);
      if (active[shard] === 1) {
        if (deliver(key, batch.linkDepths[i])) touched.add(shard);
      } else {
        stats.linkResends++;
        batch.linkKeys[kept] = key;
        batch.linkDepths[kept++] = batch.linkDepths[i];
      }
    });
    batch.linkKeys.length = kept;
    batch.linkDepths.length = kept;
    touched.forEach(wake);
    if (kept > 0) push(config.retryDelay + delay(), "links", id);
    else push(delay(), "acks", id);
  };

  /** `batched` mode: the acknowledgments of all a batch's links reach the worker. */
  const acks = (id: number): void => {
    const batch = batches.get(id);
    if (batch !== undefined && !batch.abandoned) maybeDone(batch);
  };

  /** A done report reaches the batch's shard. */
  const doneArrives = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined) return;
    const { shard, worker } = batch;
    const alive = !batch.abandoned && online[worker] === 1;
    if (active[shard] === 0) {
      if (alive) push(config.retryDelay + delay(), "done", id);
      return;
    }
    stats.messages++;
    if (batch.outstanding > 0 || batch.linkKeys.length > 0) stats.unackedAtDone++;
    batches.delete(id);
    if (!batch.expired) {
      batch.keys.forEach((key) => {
        finish(frontier, shard, key);
        if (key < assets) stats.assetsDone++;
      });
      if (leasedTo[worker] === id) leasedTo[worker] = -1;
    }
    if (holding[worker] === id) {
      holding[worker] = -1;
      if (alive && leasedTo[worker] === -1) handOut(shard, worker);
    }
  };

  /** A shard lease ran out with its owner still offline: ask the group for a new owner. */
  const elect = (shard: number): void => {
    const leaseOut = now >= inactiveSince[shard] + config.shardLease;
    if (active[shard] === 1 || electing[shard] === 1 || !leaseOut) return;
    electing[shard] = 1;
    push(delay(), "group", shard);
  };

  /** The group grants a shard to its first online candidate, if a majority is online. */
  const groupGrants = (shard: number): void => {
    const node = hasMajority(group, online) ? ownerCandidate(shard) : -1;
    if (node === -1) {
      stats.groupRetries++;
      push(config.retryDelay, "group", shard);
      return;
    }
    grant(group, shard);
    owner[shard] = node;
    stats.ownerChanges++;
    push(delay() + config.replayDelay, "activate", shard);
  };

  /** A new owner has rebuilt the shard and starts serving it, unless it went offline meanwhile. */
  const activate = (shard: number): void => {
    if (online[owner[shard]] === 0) {
      push(delay(), "group", shard);
      return;
    }
    active[shard] = 1;
    electing[shard] = 0;
    stats.shardStall += now - inactiveSince[shard];
    forgetWaiting(shard);
  };

  /**
   * The group records completion when every shard's quiet interval covers one instant, and
   * otherwise starts the next snapshot round: a poll to every shard.
   */
  const tick = (): void => {
    push(config.snapshotEvery, "tick", 0);
    if (!hasMajority(group, online)) return;
    if (allQuiet(group)) {
      complete(group, now);
      return;
    }
    snapshot++;
    stats.snapshots++;
    stats.messages += 2 * shardCount;
    // A loop: one poll per shard, each with its own delay.
    for (let shard = 0; shard < shardCount; shard++) {
      polled[shard] = snapshot;
      push(delay(), "poll", shard);
    }
  };

  /** A shard's owner answers a poll with its counters as they stand. */
  const poll = (shard: number): void => {
    if (active[shard] === 0) return;
    const state = frontier.shards[shard];
    reportBusy[shard] = state.pendingCount + state.leasedCount;
    reportReceived[shard] = state.received;
    reportDone[shard] = state.done;
    reportSnapshot[shard] = polled[shard];
    push(delay(), "report", shard);
  };

  /** A shard's report reaches the group, if it answers the current round and the group is up. */
  const report = (shard: number): void => {
    if (reportSnapshot[shard] !== snapshot || !hasMajority(group, online)) return;
    noteReport(group, shard, snapshot, reportBusy[shard], reportReceived[shard], reportDone[shard]);
  };

  /** A node went offline: its batch in hand is abandoned, and its shards lose their owner. */
  const wentOffline = (node: number): void => {
    parked[node] = 0;
    const id = holding[node];
    if (id !== -1) {
      const batch = batches.get(id);
      if (batch !== undefined) {
        countFetchesSoFar(batch);
        batch.abandoned = true;
        if (batch.expired) batches.delete(id);
      }
      holding[node] = -1;
    }
    for (let shard = 0; shard < shardCount; shard++) {
      if (owner[shard] === node && active[shard] === 1) {
        active[shard] = 0;
        inactiveSince[shard] = now;
        push(config.shardLease, "elect", shard);
      }
    }
  };

  /** A node came back: it resumes any shard whose lease has not run out, and asks for work. */
  const cameOnline = (node: number): void => {
    for (let shard = 0; shard < shardCount; shard++) {
      if (owner[shard] === node && active[shard] === 0 && electing[shard] === 0) {
        active[shard] = 1;
        stats.shardStall += now - inactiveSince[shard];
        forgetWaiting(shard);
      }
    }
    restarted[node] = 1;
    push(delay(), "request", node);
  };

  const handlers: Record<number, (id: number) => void> = {
    [KIND.request]: request,
    [KIND.batch]: batchArrives,
    [KIND.fetched]: fetched,
    [KIND.link]: link,
    [KIND.ack]: ack,
    [KIND.links]: links,
    [KIND.acks]: acks,
    [KIND.done]: doneArrives,
    [KIND.expire]: expire,
    [KIND.park]: park,
    [KIND.elect]: elect,
    [KIND.group]: groupGrants,
    [KIND.activate]: activate,
    [KIND.tick]: tick,
    [KIND.poll]: poll,
    [KIND.report]: report,
  };

  // The start: every shard has an owner, the seed URL is pending, and every online node asks for work.
  for (let shard = 0; shard < shardCount; shard++) {
    owner[shard] = ownerCandidate(shard);
    active[shard] = 1;
    grant(group, shard);
  }
  offer(frontier, 0, 0);
  for (let node = 0; node < n; node++) {
    if (online[node] === 1) push(delay(), "request", node);
  }
  push(config.snapshotEvery, "tick", 0);

  // The simulation's hot path stays a loop: each step depends on the last.
  const event: QueuedEvent = { time: 0, kind: 0, node: 0 };
  while (
    group.completedAt === undefined && queue.popInto(event) && event.time <= config.timeLimit
  ) {
    now = event.time;
    stats.events++;
    if (event.kind === CHURN_CODE.goOffline) {
      churn!.apply(event);
      wentOffline(event.node);
    } else if (event.kind === CHURN_CODE.goOnline) {
      churn!.apply(event);
      cameOnline(event.node);
    } else {
      handlers[event.kind](event.node);
    }
  }

  stats.completedAt = group.completedAt;
  stats.unfinished = frontier.shards.reduce((sum, s) => sum + s.pendingCount + s.leasedCount, 0);
  stats.linksReceived = frontier.shards.reduce((sum, s) => sum + s.received, 0);
  stats.shardStall += active.reduce(
    (sum, up, shard) => sum + (up === 1 ? 0 : now - inactiveSince[shard]),
    0,
  );
  stats.otherUrls = frontier.otherUrls.length;
  stats.pendingPeak = frontier.pendingPeak;
  const memory = Deno.memoryUsage();
  stats.memoryBytes = memory.heapUsed + memory.external;
  stats.seconds = (performance.now() - started) / 1000;
  return stats;
}
