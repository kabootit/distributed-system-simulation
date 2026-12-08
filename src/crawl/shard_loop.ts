/**
 * One loop thread of the windowed crawl (ADR-0008). It runs some of the frontier's shards, each
 * with the worker nodes whose home the shard is, and on thread 0 the coordination group as well.
 * The protocol is the one-loop engine's (src/crawl/crawl.ts, with batched events); what differs
 * is how the parts of the system reach each other.
 *
 * - A shard, with its workers, is a process: it has its own random stream and its own count of
 *   what it sends. A batch's life (request, lease, fetches, done, expiry) stays inside it. So
 *   what a process does depends only on the seed, never on which thread runs it or how many
 *   threads there are.
 * - Processes reach each other by records in mailboxes: a batch's links to the shards that own
 *   them, the acknowledgments back, the group's polls and the shards' reports, a shard's request
 *   for a new owner and the group's grant. A record enters its receiver's queue when the threads
 *   meet after the window it was sent in, and no delay is shorter than a window, so it is never
 *   late.
 * - Every thread runs the fleet's churn from the same seed, so all agree on which node is online
 *   at any instant without a message.
 */
import { createCorpus } from "../corpus/assets.ts";
import { hashPrefix, hashSlot, unit } from "../corpus/hash.ts";
import { EventQueue } from "../sim/event_queue.ts";
import { CHURN_CODE, createFleet, startChurn } from "../sim/fleet.ts";
import { Mailbox, sortByArrival } from "../sim/mailbox.ts";
import { delayFrom, MessagePool, networkDelay, totalDelay } from "../sim/network.ts";
import { createStream } from "../sim/random.ts";
import type { QueuedEvent } from "../sim/types/event_queue.ts";
import type { MailRecord } from "../sim/types/mailbox.ts";
import type { RandomStream } from "../sim/types/random.ts";
import { WINDOW, windowOf, WindowSync } from "../sim/window.ts";
import { allQuiet, complete, createGroup, grant, hasMajority, noteReport } from "./coordination.ts";
import { RingFetch } from "./fetch_ring.ts";
import {
  createBatchResult,
  createContext,
  fetchBatch,
  OUTCOMES,
  SKIP_REASONS,
} from "./fetch_work.ts";
import {
  countRun,
  createDelivery,
  createFrontier,
  deliverRun,
  finish,
  lease,
  offer,
  QUEUE_DEPTHS,
  requeue,
  warm,
} from "./frontier.ts";
import { ASSET_CODE, shardOfKey } from "./keys.ts";
import { LinkStore } from "./link_store.ts";
import { emptyStats } from "./stats.ts";
import type { Batch, CrawlStats, StopReason, TimerLane, WindowPhase } from "./types/crawl.ts";
import type { FetchResult } from "./types/fetch_work.ts";
import type { LeasedKeys } from "./types/frontier.ts";
import type { LoopEvent, LoopSetup, MailKind } from "./types/shard_loop.ts";

/** The queue's numeric code for each of the loop's events, after churn's two. */
const KIND: Record<LoopEvent, number> = {
  request: 2,
  batch: 3,
  fetched: 4,
  done: 5,
  expire: 6,
  park: 7,
  elect: 8,
  links: 9,
  ack: 10,
  poll: 11,
  activate: 12,
  tick: 13,
  grant: 14,
  report: 15,
};

/** Each kind of record's code in a mailbox. */
const MAIL: Record<MailKind, number> = {
  links: 1,
  ack: 2,
  poll: 3,
  report: 4,
  elect: 5,
  activate: 6,
};

/** The event queue's lanes, one for each timer of fixed length. */
const LANE: Record<TimerLane, number> = { expire: 0, park: 1 };

/** The reasons to stop, as the codes the threads share. */
const STOP_CODE: Record<StopReason, number> = { wallLimit: 1, memoryLimit: 2 };
export const STOP_REASONS = (Object.keys(STOP_CODE) as StopReason[])
  .toSorted((a, b) => STOP_CODE[a] - STOP_CODE[b]);

const OWNER_SALT = 0x6f776e72;

/** Salts for the delays that come from a hash of a batch: its acknowledgment, and its retries. */
const ACK_SALT = 0x61636b31;
const RETRY_SALT = 0x72747231;

/** A report packs its shard and its snapshot round into one number: `round × ROUND + shard`. */
const ROUND = 1 << 16;

/** Windows between thread 0's checks of resident memory. */
const MEMORY_EVERY = 256;

/** A batch's number travels in 32 bits, as an event's and as a hash's input. */
const MAX_ID = 2 ** 32;

/** Run thread `setup.thread`'s part of a crawl to its end, and return what it counted. */
export function runShardLoop(setup: LoopSetup): CrawlStats {
  const started = performance.now();
  const { thread, threads, crawl: config, fleet: fleetConfig } = setup;
  const corpus = createCorpus(setup.corpus);
  const n = fleetConfig.nodeCount;
  const shardCount = config.shards;
  const seed = fleetConfig.seed;
  const { rules } = config;
  if (shardCount >= ROUND) throw new Error(`crawl: fewer than ${ROUND} shards`);
  if (rules.depthLimit >= QUEUE_DEPTHS - 1) {
    throw new Error(`crawl: a depth limit below ${QUEUE_DEPTHS - 1}`);
  }

  // What is local: this thread's shards, and the nodes whose home is one of them.
  const threadOf = (shard: number): number => shard % threads;
  const isLocal = (shard: number): boolean => shard % threads === thread;
  const homeOf = (node: number): number => node % shardCount;
  const localShards = Array.from({ length: shardCount }, (_, shard) => shard).filter(isLocal);
  /** The group's process number, after the shards'; then one per thread, for acknowledgments. */
  const GROUP = shardCount;
  const runsGroup = thread === 0;

  // The fleet and its churn, the same on every thread.
  const fleet = createFleet(fleetConfig);
  const online = fleet.online;
  const churnQueue = new EventQueue(n);
  const churn = config.churn ? startChurn(fleet, fleetConfig, churnQueue) : undefined;
  /** When each node last went offline, to tell whether a sender left after it sent. */
  const lastOffline = new Float64Array(n).fill(-Infinity);

  const queue = new EventQueue(1024, 2);
  const sync = new WindowSync(setup.window, thread);
  const outboxes = setup.mail[thread].map((share) => new Mailbox(share));
  const inboxes = setup.mail.map((row) => new Mailbox(row[thread]));
  const frontier = createFrontier(corpus, shardCount, setup.seen, 1 / threads);
  const ctx = createContext(corpus, rules, "ids", config.sampleShare, {
    seen: setup.seen,
    shards: shardCount,
  });
  /** Every batch's fetches go into this one result, which the loop uses before the next. */
  const batchResult = createBatchResult(config.batchSize);
  /** With fetch threads: this loop thread's slots with them. Without: fetches happen here. */
  const ring = setup.fetch === undefined ? undefined : new RingFetch(setup.fetch, setup.fetchWork!);
  const group = runsGroup ? createGroup(seed, config.groupSize, n, shardCount) : undefined;
  const pool = new MessagePool();
  const store = new LinkStore();
  /**
   * Links of a record that still wait for their shard to have an owner, by the record's slot,
   * and how many times they have tried.
   */
  const keptOf = new Map<number, number[]>();
  const triesOf = new Map<number, number>();

  // Each process's random stream and its count of records sent.
  const streams: (RandomStream | undefined)[] = Array.from(
    { length: shardCount + 1 },
    (_, process) =>
      process === GROUP
        ? (runsGroup ? createStream(seed, "network", GROUP + 1) : undefined)
        : (isLocal(process) ? createStream(seed, "network", process + 1) : undefined),
  );
  const sent = new Float64Array(shardCount + 1 + threads);
  const batchSeq = new Float64Array(shardCount);

  // Each shard's ownership, and each worker's state, as in the one-loop engine.
  const owner = new Int32Array(shardCount);
  const active = new Uint8Array(shardCount);
  const electing = new Uint8Array(shardCount);
  const inactiveSince = new Float64Array(shardCount);
  /**
   * How long a shard has gone without an owner at `time`, in whole microseconds: whole numbers
   * add up to the same total in any order, so the total does not depend on which thread ran
   * which shard.
   */
  const stallUntil = (shard: number, time: number): number =>
    Math.max(0, Math.round(time - inactiveSince[shard]));
  const waiting: number[][] = Array.from({ length: shardCount }, (): number[] => []);
  const parked = new Uint8Array(n);
  const parkUntil = new Float64Array(n);
  const leasedTo = new Float64Array(n).fill(-1);
  const holding = new Float64Array(n).fill(-1);
  const restarted = new Uint8Array(n);
  const batches = new Map<number, Batch>();
  const spareUrls: LeasedKeys[] = [];
  let snapshot = 0;

  const stats = emptyStats(corpus.layout.reachable);
  const outcomeCounts = new Float64Array(OUTCOMES.length);
  const skipCounts = new Float64Array(SKIP_REASONS.length);
  const delivery = createDelivery(shardCount);
  const oneNumber = new Uint32Array(1);
  const oneCode = new Uint8Array(1);

  let now = 0;
  /** The earliest arrival among the records sent in the current window. */
  let earliestSent = Infinity;

  /** A message delay drawn from a process's own stream. */
  const delay = (process: number): number => networkDelay(streams[process]!);
  /** A delay that depends only on a batch and a purpose, the same wherever it is worked out. */
  const batchDelay = (id: number, salt: number, slot: number): number =>
    delayFrom(unit(seed, id, salt, 2 * slot), unit(seed, id, salt, 2 * slot + 1));
  const push = (after: number, kind: LoopEvent, id: number): void =>
    queue.push(now + after, KIND[kind], id);
  /** Send a record from a process to the thread that runs its receiver. */
  const send = (
    to: number,
    after: number,
    from: number,
    kind: MailKind,
    a = 0,
    b = 0,
    c = 0,
    d = 0,
  ): void => {
    // A record enters its receiver's queue after this window, so it must not arrive inside it.
    if (after < WINDOW) throw new Error("crawl: a message faster than a window of virtual time");
    const time = now + after;
    if (time < earliestSent) earliestSent = time;
    outboxes[to].write(time, from, sent[from]++, MAIL[kind], a, b, c, d);
  };

  /** The first online node in a shard's fixed order of owner candidates, or -1. */
  const ownerCandidate = (shard: number): number => {
    const prefix = hashPrefix(seed, shard, OWNER_SALT);
    for (let slot = 0; slot < 4 * n; slot++) {
      const node = hashSlot(prefix, slot) % n;
      if (online[node] === 1) return node;
    }
    return -1;
  };

  const forgetWaiting = (shard: number): void => {
    waiting[shard].forEach((worker) => (parked[worker] = 0));
    waiting[shard].length = 0;
  };

  const forget = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined) return;
    batches.delete(id);
    ring?.release(id);
    spareUrls.push({ numbers: batch.numbers, codes: batch.codes, depths: batch.depths });
  };

  /** Lease a batch to a worker, or park the worker when the shard has nothing pending. */
  const handOut = (shard: number, worker: number): void => {
    if (frontier.pending[shard] === 0) {
      if (parked[worker] === 0) {
        parked[worker] = 1;
        waiting[shard].push(worker);
      }
      parkUntil[worker] = now + config.parkTimeout;
      queue.pushInOrder(LANE.park, now + config.parkTimeout, KIND.park, worker);
      return;
    }
    const urls = spareUrls.pop() ?? {
      numbers: new Uint32Array(config.batchSize),
      codes: new Uint8Array(config.batchSize),
      depths: new Uint8Array(config.batchSize),
    };
    // A batch's number is the same on any layout of threads: its shard, and its place among
    // that shard's batches.
    const id = batchSeq[shard]++ * shardCount + shard;
    if (id >= MAX_ID) throw new Error("crawl: too many batches for one shard");
    const batch: Batch = {
      count: lease(frontier, shard, config.batchSize, urls),
      numbers: urls.numbers,
      codes: urls.codes,
      depths: urls.depths,
      id,
      shard,
      worker,
      next: 0,
      fetchedAll: false,
      outstanding: 0,
      doneSent: false,
      expired: false,
      abandoned: false,
      work: undefined,
      bytes: 0,
      linksLeft: 0,
      undelivered: undefined,
      fetchStart: 0,
      fetchEnd: 0,
    };
    batches.set(id, batch);
    leasedTo[worker] = id;
    parked[worker] = 0;
    stats.batches++;
    stats.messages++;
    push(delay(shard), "batch", id);
    queue.pushInOrder(LANE.expire, now + config.batchLease, KIND.expire, id);
  };

  /** Give pending URLs to parked workers. */
  const wake = (shard: number): void => {
    const list = waiting[shard];
    while (frontier.pending[shard] > 0 && list.length > 0) {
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
    for (let i = 0; i < batch.count; i++) {
      requeue(frontier, batch.shard, batch.numbers[i], batch.codes[i], batch.depths[i]);
    }
    if (leasedTo[batch.worker] === id) leasedTo[batch.worker] = -1;
    if (batch.abandoned) forget(id);
    wake(batch.shard);
  };

  /** A worker asks its home shard for work. */
  const request = (worker: number): void => {
    if (online[worker] === 0 || holding[worker] !== -1) return;
    const shard = homeOf(worker);
    if (active[shard] === 0) {
      push(config.retryDelay + delay(shard), "request", worker);
      return;
    }
    if (restarted[worker] === 1) {
      restarted[worker] = 0;
      if (leasedTo[worker] !== -1) expire(leasedTo[worker]);
    }
    if (leasedTo[worker] === -1) handOut(shard, worker);
  };

  /** A worker's own park timer: ask again, in case its shard's owner forgot it. */
  const park = (worker: number): void => {
    const idle = online[worker] === 1 && holding[worker] === -1 && leasedTo[worker] === -1;
    if (now === parkUntil[worker] && idle) push(delay(homeOf(worker)), "request", worker);
  };

  /** A batch arrives at its worker, which starts fetching: one event for all its fetches. */
  const batchArrives = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined) return;
    const worker = batch.worker;
    if (batch.expired || online[worker] === 0 || holding[worker] !== -1) {
      if (batch.expired) forget(id);
      return;
    }
    holding[worker] = id;
    ring?.submit(id, batch);
    const wait = totalDelay(streams[batch.shard]!, 2 * batch.count);
    batch.fetchStart = now;
    batch.fetchEnd = now + wait;
    push(wait, "fetched", id);
  };

  /** A worker went offline partway through its batch: count the fetches it had made. */
  const countFetchesSoFar = (batch: Batch): void => {
    if (batch.fetchedAll || batch.fetchEnd === 0) return;
    const share = (now - batch.fetchStart) / (batch.fetchEnd - batch.fetchStart);
    stats.fetches += Math.floor(share * batch.count);
  };

  /** Count a batch's fetches from the totals of batch `b` of a result. */
  const countFetches = (batch: Batch, result: FetchResult, b: number): void => {
    stats.fetches += batch.count;
    for (let outcome = 0; outcome < outcomeCounts.length; outcome++) {
      outcomeCounts[outcome] += result.outcomes[outcomeCounts.length * b + outcome];
    }
    for (let reason = 0; reason < skipCounts.length; reason++) {
      skipCounts[reason] += result.skips[skipCounts.length * b + reason];
    }
    stats.storedOther += result.storedOther[b];
    stats.linksFound += result.linksFound[b];
    if (result.deepestAsset[b] > stats.deepestAsset) stats.deepestAsset = result.deepestAsset[b];
    batch.bytes += result.bytes[b];
  };

  /** The worker reports its batch done, once every link is acknowledged. */
  const maybeDone = (batch: Batch): void => {
    if (batch.fetchedAll && batch.outstanding === 0 && !batch.doneSent) {
      batch.doneSent = true;
      push(delay(batch.shard), "done", batch.id);
    }
  };

  /**
   * A batch's fetches end. The worker sends its links on: one record to each thread that runs a
   * shard they are for, all arriving at one time, and it waits for one acknowledgment per record.
   */
  const fetched = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined || batch.abandoned) return;
    // The result: fetched here and now, or by a fetch thread since the batch reached its worker.
    const taken = ring?.take(id);
    const result = taken?.result ?? fetchBatch(ctx, batch, batchResult);
    const first = taken?.first ?? 0;
    if (ring === undefined) {
      stats.sampled += result.sampled;
      stats.mismatches += result.mismatches;
    }
    batch.fetchedAll = true;
    countFetches(batch, result, taken?.batch ?? 0);
    const { linkNumber, linkCode, linkEnd, seenEnd, seenShard } = result;
    const last = first + batch.count - 1;
    let from = first === 0 ? 0 : linkEnd[first - 1];
    const seenFrom = first === 0 ? 0 : seenEnd[first - 1];
    const seenTo = seenEnd[last];
    stats.linksSeenAhead += seenTo - seenFrom;
    stats.linksSent += linkEnd[last] - from + seenTo - seenFrom;
    if (linkEnd[last] - from + seenTo - seenFrom === 0) {
      ring?.release(id);
      maybeDone(batch);
      return;
    }
    // Loops: every followed link of the crawl passes here on its way out.
    for (let i = 0; i < batch.count; i++) {
      const depth = (batch.depths[i] + 1) << 8;
      const end = linkEnd[first + i];
      for (let l = from; l < end; l++) {
        const number = linkNumber[l];
        const code = linkCode[l];
        outboxes[shardOfKey(number, code, shardCount) % threads].pushLink(number, code | depth);
      }
      from = end;
    }
    for (let l = seenFrom; l < seenTo; l++) {
      outboxes[seenShard[l] % threads].pushShort(seenShard[l]);
    }
    ring?.release(id);
    const after = delay(batch.shard);
    for (let to = 0; to < threads; to++) {
      if (outboxes[to].pending === 0) continue;
      send(to, after, batch.shard, "links", id, batch.worker, now);
      batch.outstanding++;
    }
  };

  /** Count the links that just reached their shards, and let those shards hand out work. */
  const settle = (): void => {
    stats.messages += 2 * delivery.delivered;
    stats.linksNew += delivery.fresh;
    delivery.delivered = 0;
    delivery.fresh = 0;
    delivery.touched.forEach((shard) => {
      delivery.isTouched[shard] = 0;
      wake(shard);
    });
    delivery.touched.length = 0;
  };

  /**
   * A record of a batch's links arrives, or its links that waited try again. A link whose shard
   * has no owner waits here and tries again; the record is acknowledged once all are delivered.
   * If the worker that sent it has gone offline since, nothing is delivered: its batch goes out
   * again, and the next worker sends the links anew.
   */
  const linksArrive = (slot: number): void => {
    const id = store.a(slot);
    const waited = keptOf.get(slot);
    if (lastOffline[store.b(slot)] >= store.c(slot)) {
      keptOf.delete(slot);
      triesOf.delete(slot);
      store.free(slot);
      return;
    }
    const kept: number[] = [];
    delivery.kept = kept;
    if (waited === undefined) {
      const chunk = store.chunk(slot);
      const { numbers, codes, depths } = chunk;
      const from = store.linkFrom(slot);
      const to = from + store.linkCount(slot);
      warm(frontier, numbers, codes, from, to, delivery);
      // A loop over runs of links from one URL, which share a depth.
      for (let run = from; run < to;) {
        let end = run + 1;
        while (end < to && depths[end] === depths[run]) end++;
        deliverRun(frontier, numbers, codes, run, end, depths[run], active, delivery);
        run = end;
      }
      const shardFrom = store.shardFrom(slot);
      countRun(
        frontier,
        chunk.shards,
        shardFrom,
        shardFrom + store.shardCount(slot),
        active,
        delivery,
      );
    } else {
      for (let l = 0; l < waited.length; l += 3) {
        oneNumber[0] = waited[l];
        oneCode[0] = waited[l + 1];
        deliverRun(frontier, oneNumber, oneCode, 0, 1, waited[l + 2], active, delivery);
      }
    }
    stats.linkResends += kept.length / 3;
    settle();
    if (kept.length > 0) {
      // The tries of one batch's links come at the same times on every thread.
      const tries = (triesOf.get(slot) ?? 0) + 1;
      triesOf.set(slot, tries);
      keptOf.set(slot, kept);
      push(config.retryDelay + batchDelay(id, RETRY_SALT, tries), "links", slot);
      return;
    }
    keptOf.delete(slot);
    triesOf.delete(slot);
    store.free(slot);
    const home = id % shardCount;
    send(threadOf(home), batchDelay(id, ACK_SALT, 0), GROUP + 1 + thread, "ack", id);
  };

  /** An acknowledgment of one of a batch's link records reaches the worker. */
  const ackArrives = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined || batch.abandoned) return;
    batch.outstanding--;
    maybeDone(batch);
  };

  /** A done report reaches the batch's shard. */
  const doneArrives = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined) return;
    const { shard, worker } = batch;
    const alive = !batch.abandoned && online[worker] === 1;
    if (active[shard] === 0) {
      if (alive) push(config.retryDelay + delay(shard), "done", id);
      return;
    }
    stats.messages++;
    if (batch.outstanding > 0) stats.unackedAtDone++;
    forget(id);
    if (!batch.expired) {
      finish(frontier, shard, batch.count);
      for (let i = 0; i < batch.count; i++) {
        if (batch.codes[i] === ASSET_CODE) stats.assetsDone++;
      }
      stats.bytesFetched += batch.bytes;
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
    send(0, delay(shard), shard, "elect", shard);
  };

  /** The group's grant reaches a shard: the new owner serves it, unless it has gone offline. */
  const activate = (slot: number): void => {
    const shard = pool.a(slot);
    const node = pool.b(slot);
    pool.release(slot);
    owner[shard] = node;
    if (online[node] === 0) {
      send(0, delay(shard), shard, "elect", shard);
      return;
    }
    active[shard] = 1;
    electing[shard] = 0;
    stats.shardStall += stallUntil(shard, now);
    forgetWaiting(shard);
  };

  /** A shard's owner answers the group's poll with its counters as they stand. */
  const poll = (slot: number): void => {
    const shard = pool.a(slot);
    const round = pool.b(slot);
    pool.release(slot);
    if (active[shard] === 0) return;
    const busy = frontier.pending[shard] + frontier.leased[shard];
    send(
      0,
      delay(shard),
      shard,
      "report",
      round * ROUND + shard,
      busy,
      frontier.received[shard],
      frontier.done[shard],
    );
  };

  // The coordination group, on thread 0.

  /** The group records completion, or starts the next snapshot round: a poll to every shard. */
  const tick = (): void => {
    push(config.snapshotEvery, "tick", 0);
    if (!hasMajority(group!, online)) return;
    if (allQuiet(group!)) {
      complete(group!, now);
      sync.complete(now);
      return;
    }
    snapshot++;
    stats.snapshots++;
    stats.messages += 2 * shardCount;
    for (let shard = 0; shard < shardCount; shard++) {
      send(threadOf(shard), delay(GROUP), GROUP, "poll", shard, snapshot);
    }
  };

  /** A shard's report reaches the group, if it answers the current round and the group is up. */
  const report = (slot: number): void => {
    const packed = pool.a(slot);
    const round = Math.floor(packed / ROUND);
    if (round === snapshot && hasMajority(group!, online)) {
      noteReport(group!, packed % ROUND, snapshot, pool.b(slot), pool.c(slot), pool.d(slot));
    }
    pool.release(slot);
  };

  /** The group grants a shard to its first online candidate, if a majority is online. */
  const grantShard = (shard: number): void => {
    const node = hasMajority(group!, online) ? ownerCandidate(shard) : -1;
    if (node === -1) {
      stats.groupRetries++;
      push(config.retryDelay, "grant", shard);
      return;
    }
    grant(group!, shard);
    stats.ownerChanges++;
    send(threadOf(shard), delay(GROUP) + config.replayDelay, GROUP, "activate", shard, node);
  };

  // Churn, which every thread applies; each acts on what is local to it.

  const wentOffline = (node: number): void => {
    lastOffline[node] = now;
    if (isLocal(homeOf(node))) {
      parked[node] = 0;
      const id = holding[node];
      if (id !== -1) {
        const batch = batches.get(id);
        if (batch !== undefined) {
          countFetchesSoFar(batch);
          batch.abandoned = true;
          ring?.release(id);
          if (batch.expired) forget(id);
        }
        holding[node] = -1;
      }
    }
    for (const shard of localShards) {
      if (owner[shard] === node && active[shard] === 1) {
        active[shard] = 0;
        inactiveSince[shard] = now;
        push(config.shardLease, "elect", shard);
      }
    }
  };

  const cameOnline = (node: number): void => {
    for (const shard of localShards) {
      if (owner[shard] === node && active[shard] === 0 && electing[shard] === 0) {
        active[shard] = 1;
        stats.shardStall += stallUntil(shard, now);
        forgetWaiting(shard);
      }
    }
    if (isLocal(homeOf(node))) {
      restarted[node] = 1;
      push(delay(homeOf(node)), "request", node);
    }
  };

  const handlers: Record<number, (id: number) => void> = {
    [KIND.request]: request,
    [KIND.batch]: batchArrives,
    [KIND.fetched]: fetched,
    [KIND.done]: doneArrives,
    [KIND.expire]: expire,
    [KIND.park]: park,
    [KIND.elect]: elect,
    [KIND.links]: linksArrive,
    [KIND.ack]: ackArrives,
    [KIND.poll]: poll,
    [KIND.activate]: activate,
    [KIND.tick]: tick,
    [KIND.grant]: grantShard,
    [KIND.report]: report,
  };

  /** Put a record that came through a mailbox on the queue, as the event of its kind. */
  const record: MailRecord = {
    time: 0,
    process: 0,
    seq: 0,
    kind: 0,
    a: 0,
    b: 0,
    c: 0,
    d: 0,
    linkFrom: 0,
    linkCount: 0,
    shortFrom: 0,
    shortCount: 0,
  };
  const accept = (inbox: Mailbox, index: number): void => {
    inbox.read(index, record);
    const { time, kind, a, b, c, d } = record;
    if (kind === MAIL.links) queue.push(time, KIND.links, store.put(inbox, record));
    else if (kind === MAIL.ack) queue.push(time, KIND.ack, a);
    else if (kind === MAIL.poll) queue.push(time, KIND.poll, pool.put(a, b, 0));
    else if (kind === MAIL.report) queue.push(time, KIND.report, pool.put(a, b, c, d));
    else if (kind === MAIL.elect) queue.push(time, KIND.grant, a);
    else queue.push(time, KIND.activate, pool.put(a, b, 0));
  };

  /**
   * Take every record the threads sent this one in the last window, in the order of arrival
   * time, then sending process, then that process's count: an order no layout of threads changes.
   */
  const order: number[] = [];
  const orderTime: number[] = [];
  const orderProcess: number[] = [];
  const orderSeq: number[] = [];
  /** For each record in `order`: the inbox it is in and its index there, two entries a record. */
  const orderFrom: number[] = [];
  const takeMail = (): void => {
    order.length = 0;
    orderTime.length = 0;
    orderProcess.length = 0;
    orderSeq.length = 0;
    orderFrom.length = 0;
    inboxes.forEach((inbox, from) => {
      for (let index = 0; index < inbox.records; index++) {
        inbox.read(index, record);
        order.push(order.length);
        orderTime.push(record.time);
        orderProcess.push(record.process);
        orderSeq.push(record.seq);
        orderFrom.push(from, index);
      }
    });
    sortByArrival(order, orderTime, orderProcess, orderSeq);
    order.forEach((i) => accept(inboxes[orderFrom[2 * i]], orderFrom[2 * i + 1]));
  };

  // The start: every local shard has an owner, the seed URL is pending on the thread that runs
  // its shard, and every online local node asks for work, in node order.
  for (const shard of localShards) {
    owner[shard] = ownerCandidate(shard);
    active[shard] = 1;
  }
  if (group !== undefined) {
    for (let shard = 0; shard < shardCount; shard++) grant(group, shard);
    push(config.snapshotEvery, "tick", 0);
  }
  if (isLocal(shardOfKey(0, ASSET_CODE, shardCount))) offer(frontier, 0, ASSET_CODE, 0);
  for (let node = 0; node < n; node++) {
    if (online[node] === 1 && isLocal(homeOf(node))) push(delay(homeOf(node)), "request", node);
  }

  /** With `profile` on: this thread's wall milliseconds in each phase of its windows. */
  const phaseMillis: Record<WindowPhase, number> = { events: 0, fetchRing: 0, meet: 0, mail: 0 };
  const clock = (): number => config.profile ? performance.now() : 0;

  // Windows: run this thread's events inside the window, meet, take the mail, meet, go on.
  const event: QueuedEvent = { time: 0, kind: 0, node: 0 };
  let windowStart = 0;
  let windows = 0;
  let stopped = 0;
  for (;;) {
    const end = windowStart + WINDOW;
    earliestSent = Infinity;
    const t0 = clock();
    outboxes.forEach((outbox) => outbox.reset());
    // The simulation's hot path stays a loop: each step depends on the last.
    for (;;) {
      const next = queue.nextTime();
      const nextChurn = churnQueue.nextTime();
      if (Math.min(next, nextChurn) >= end || Math.min(next, nextChurn) > config.timeLimit) break;
      if (nextChurn <= next) {
        churnQueue.popInto(event);
        now = event.time;
        churn!.apply(event);
        if (event.kind === CHURN_CODE.goOffline) wentOffline(event.node);
        else cameOnline(event.node);
      } else {
        queue.popInto(event);
        now = event.time;
        stats.events++;
        handlers[event.kind](event.node);
      }
    }
    outboxes.forEach((outbox) => outbox.commit());
    const t1 = clock();
    // The batches that reached their workers in this window go out to the fetch threads now,
    // and the results that are back come in, so no slot stays held over the meeting.
    ring?.flush();
    ring?.drain();
    const t2 = clock();
    sync.publish(
      Math.min(queue.nextTime(), churnQueue.nextTime(), earliestSent),
      frontier.pendingNow,
    );
    if (runsGroup) {
      // Thread 0 keeps the machine's limits for every thread.
      if ((performance.now() - started) / 1000 > config.wallLimit) sync.stop(STOP_CODE.wallLimit);
      if (windows++ % MEMORY_EVERY === 0) {
        stats.peakRss = Math.max(stats.peakRss, Deno.memoryUsage().rss);
        if (stats.peakRss > config.memoryLimit) sync.stop(STOP_CODE.memoryLimit);
      }
    }
    sync.meet();
    const t3 = clock();
    // Between the two meetings no thread writes what the others read here, so every thread
    // reads the same and takes the same way out.
    takeMail();
    stopped = sync.stopped();
    stats.completedAt = sync.completedAt();
    const earliest = sync.earliest();
    if (runsGroup) stats.pendingPeak = Math.max(stats.pendingPeak, sync.pending());
    const t4 = clock();
    sync.meet();
    if (config.profile) {
      phaseMillis.events += t1 - t0;
      phaseMillis.fetchRing += t2 - t1;
      phaseMillis.meet += t3 - t2 + clock() - t4;
      phaseMillis.mail += t4 - t3;
    }
    if (stopped !== 0 || stats.completedAt !== undefined || earliest > config.timeLimit) break;
    windowStart = windowOf(earliest);
  }
  if (stopped !== 0) stats.stoppedBy = STOP_REASONS[stopped - 1];
  if (config.profile) {
    stats.loopSeconds = {
      events: phaseMillis.events / 1000,
      fetchRing: phaseMillis.fetchRing / 1000,
      meet: phaseMillis.meet / 1000,
      mail: phaseMillis.mail / 1000,
    };
  }
  if (ring !== undefined) {
    stats.sampled = ring.totals.sampled;
    stats.mismatches = ring.totals.mismatches;
    stats.resultWaits = ring.waits;
  }

  OUTCOMES.forEach((outcome, code) => (stats.outcomes[outcome] = outcomeCounts[code]));
  SKIP_REASONS.forEach((reason, code) => (stats.skips[reason] = skipCounts[code]));
  const total = (perShard: Float64Array): number => perShard.reduce((sum, value) => sum + value, 0);
  stats.unfinished = total(frontier.pending) + total(frontier.leased);
  const inHand = batches.values()
    .filter((batch) => !batch.abandoned && !batch.expired && batch.fetchedAll)
    .reduce((sum, batch) => sum + batch.count, 0);
  stats.duplicateFetches = stats.fetches - total(frontier.done) - inHand;
  stats.linksReceived = total(frontier.received);
  // The crawl's end is the same instant on every thread, whatever this thread's last event was:
  // the completion signal, or the end of the last window.
  const crawlEnd = stats.completedAt ?? Math.min(windowStart + WINDOW, config.timeLimit);
  stats.shardStall += localShards.reduce(
    (sum, shard) => sum + (active[shard] === 1 ? 0 : stallUntil(shard, crawlEnd)),
    0,
  );
  stats.otherUrls = frontier.others.size;
  const memory = Deno.memoryUsage();
  stats.memoryBytes = memory.heapUsed + memory.external;
  stats.peakRss = Math.max(stats.peakRss, memory.rss);
  return stats;
}
