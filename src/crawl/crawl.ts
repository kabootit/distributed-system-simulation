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
 * - The group polls every shard for its counters and records completion when every shard's
 *   quiet interval covers a common instant (src/crawl/coordination.ts).
 *
 * What a fetch finds is pure work (src/crawl/fetch_work.ts), by URL text or by ids. This is the
 * one-loop engine: everything on one thread, with one event per link or batched events. It is
 * the reference for the windowed engine (src/crawl/windowed.ts), which runs the same protocol
 * on several threads and carries the crawl at full scale (ADR-0008).
 */
import { hashPrefix, hashSlot } from "../corpus/hash.ts";
import type { Corpus } from "../corpus/types/assets.ts";
import { EventQueue } from "../sim/event_queue.ts";
import { CHURN_CODE, createFleet, DAY, SECOND, startChurn } from "../sim/fleet.ts";
import { MessagePool, networkDelay, totalDelay } from "../sim/network.ts";
import { createStream } from "../sim/random.ts";
import type { QueuedEvent } from "../sim/types/event_queue.ts";
import type { FleetConfig } from "../sim/types/fleet.ts";
import { DEFAULT_RULES } from "./canonical.ts";
import { allQuiet, complete, createGroup, grant, hasMajority, noteReport } from "./coordination.ts";
import { createContext, fetchGroup, OUTCOMES, requestFor, SKIP_REASONS } from "./fetch_work.ts";
import {
  countRun,
  createDelivery,
  createFrontier,
  deliverLinks,
  deliverRun,
  finish,
  keyOf,
  lease,
  offer,
  QUEUE_DEPTHS,
  requeue,
  shardOf,
  urlOf,
} from "./frontier.ts";
import { ASSET_CODE, codeOf, keyFrom, numberOf } from "./keys.ts";
import type { Batch, CrawlConfig, CrawlEvent, CrawlStats, TimerLane } from "./types/crawl.ts";
import type { BatchUrls, BatchWork, FetchResult } from "./types/fetch_work.ts";
import type { LeasedKeys } from "./types/frontier.ts";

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

/** The event queue's lanes, one for each timer of fixed length. */
const LANE: Record<TimerLane, number> = { expire: 0, park: 1 };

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
  work: "ids",
  sampleShare: 0.01,
  churn: true,
  timeLimit: DAY,
  wallLimit: Infinity,
  memoryLimit: Infinity,
  profile: false,
  rules: DEFAULT_RULES,
};

/** Events between checks of the wall clock, and between checks of resident memory. */
const CLOCK_EVERY = 1 << 10;
const MEMORY_EVERY = 1 << 16;

/** The most shards a crawl takes: a fetch result holds a shard in 16 bits. */
const MAX_SHARDS = 1 << 16;

/**
 * Run a crawl of `corpus` on a fleet, from the seed URL to the completion signal, the time limit
 * or a limit of the machine.
 */
export function runCrawl(
  corpus: Corpus,
  fleetConfig: FleetConfig,
  config: CrawlConfig,
): CrawlStats {
  const started = performance.now();
  const n = fleetConfig.nodeCount;
  const shardCount = config.shards;
  const { rules } = config;
  const fleet = createFleet(fleetConfig);
  const online = fleet.online;
  // Two lanes beside the heap, for the two timers of fixed length: a batch's lease and a parked
  // worker's wait. A million of them wait at any moment of a full-scale crawl.
  const queue = new EventQueue(n, 2);
  const churn = config.churn ? startChurn(fleet, fleetConfig, queue) : undefined;
  const network = createStream(fleetConfig.seed, "network");
  const frontier = createFrontier(corpus, shardCount);
  const group = createGroup(fleetConfig.seed, config.groupSize, n, shardCount);
  const pool = new MessagePool();

  // The fetch work. By text, a URL of no known shape keeps its text in the frontier's table. By
  // ids, a batched fetch also looks at the frontier's seen bits and sends a link to a URL
  // already seen as its shard alone (src/crawl/fetch_work.ts).
  if (shardCount > MAX_SHARDS) throw new Error(`crawl: at most ${MAX_SHARDS} shards`);
  if (rules.depthLimit >= QUEUE_DEPTHS - 1) {
    throw new Error(`crawl: a depth limit below ${QUEUE_DEPTHS - 1}`);
  }
  const ctx = createContext(
    corpus,
    rules,
    config.work,
    config.sampleShare,
    config.work === "text"
      ? {
        keyOf: (url) => keyOf(frontier, url),
        urlOf: (number, code) => urlOf(frontier, number, code),
      }
      : { seen: frontier.seen, shards: shardCount },
  );
  /** Fetch a batch's URLs here and now; `markSeen` as `fetchGroup` takes it. */
  const fetch = (urls: BatchUrls, markSeen: boolean): FetchResult => {
    const result = fetchGroup(ctx, requestFor(urls), markSeen);
    stats.sampled += result.sampled;
    stats.mismatches += result.mismatches;
    return result;
  };
  /** One URL as a batch, reused, for a fetch made at once. */
  const single: BatchUrls = {
    count: 1,
    numbers: new Uint32Array(1),
    codes: new Uint8Array(1),
    depths: new Uint8Array(1),
  };
  /**
   * Arrays for a batch's URLs, with room for a full batch. A batch takes a set when a shard
   * leases it out and gives the set back when the loop forgets the batch, so the crawl allocates
   * as many sets as it ever has batches alive at once.
   */
  const spareUrls: LeasedKeys[] = [];
  const takeUrls = (): LeasedKeys =>
    spareUrls.pop() ?? {
      numbers: new Uint32Array(config.batchSize),
      codes: new Uint8Array(config.batchSize),
      depths: new Uint8Array(config.batchSize),
    };
  /** With `profile` on: wall milliseconds by event code. */
  const kindMillis = new Float64Array(KIND.report + 1);
  const outcomeCounts = new Float64Array(OUTCOMES.length);
  const skipCounts = new Float64Array(SKIP_REASONS.length);
  /** The record of link deliveries, and one link's key for a delivery of a single link. */
  const delivery = createDelivery(shardCount);
  const oneNumber = new Uint32Array(1);
  const oneCode = new Uint8Array(1);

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
    bytesFetched: 0,
    linksSeenAhead: 0,
    sampled: 0,
    mismatches: 0,
    resultWaits: 0,
    peakRss: 0,
    stoppedBy: undefined,
    loopSeconds: {},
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

  /** Drop a batch that nothing will ask for again, and its fetch result with it. */
  const forget = (id: number): void => {
    const batch = batches.get(id);
    if (batch === undefined) return;
    batches.delete(id);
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
    const urls = takeUrls();
    const batch: Batch = {
      count: lease(frontier, shard, config.batchSize, urls),
      numbers: urls.numbers,
      codes: urls.codes,
      depths: urls.depths,
      id: nextBatch++,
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
    batches.set(batch.id, batch);
    leasedTo[worker] = batch.id;
    parked[worker] = 0;
    stats.batches++;
    stats.messages++;
    push(delay(), "batch", batch.id);
    queue.pushInOrder(LANE.expire, now + config.batchLease, KIND.expire, batch.id);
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
    // A loop over the batch's URLs: its arrays have room for a full batch, so `count` bounds it.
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
      if (batch.expired) forget(id);
      return;
    }
    holding[worker] = id;
    // A fetch is a request and a response, two delays; a whole batch's fetches take one draw.
    const wait = config.eventMode === "perLink"
      ? fetchDelay()
      : totalDelay(network, 2 * batch.count);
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
    stats.fetches += Math.floor(share * batch.count);
  };

  /**
   * A worker has fetched `urls` URLs of a batch, and the totals of batch `b` of `result` say what
   * they found: count the fetches and their outcomes, and keep the bytes for when the batch is
   * done. Returns how many links the worker follows from URLs `first` to `end` of the result.
   */
  const countFetches = (
    batch: Batch,
    urls: number,
    result: FetchResult,
    b: number,
    first: number,
    end: number,
  ): number => {
    stats.fetches += urls;
    // Loops: a few counters a batch, on the path every fetch takes.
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
    const seenAhead = result.seenEnd[end - 1] - (first === 0 ? 0 : result.seenEnd[first - 1]);
    const followed = seenAhead + result.linkEnd[end - 1] -
      (first === 0 ? 0 : result.linkEnd[first - 1]);
    stats.linksSeenAhead += seenAhead;
    stats.linksSent += followed;
    return followed;
  };

  /** `perLink` mode: the worker fetches one URL of its batch and sends each link on its way. */
  const fetchOne = (batch: Batch, i: number): void => {
    single.numbers[0] = batch.numbers[i];
    single.codes[0] = batch.codes[i];
    single.depths[0] = batch.depths[i];
    // Each link travels on its own, so none may count as seen ahead of its arrival.
    const result = fetch(single, false);
    const followed = countFetches(batch, 1, result, 0, 0, 1);
    batch.outstanding += followed;
    // A loop: one event per link, each with its own delay.
    for (let l = 0; l < followed; l++) {
      const key = keyFrom(result.linkNumber[l], result.linkCode[l]);
      push(delay(), "link", pool.put(key, batch.depths[i] + 1, batch.id));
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
      if (batch.next < batch.count) {
        push(fetchDelay(), "fetched", id);
        return;
      }
    } else {
      // The whole batch's fetches end here, in one event.
      const taken: BatchWork = { result: fetch(batch, true), batch: 0, first: 0 };
      batch.work = taken;
      const { result, first } = taken;
      batch.linksLeft = countFetches(
        batch,
        batch.count,
        result,
        taken.batch,
        first,
        first + batch.count,
      );
    }
    batch.fetchedAll = true;
    if (batch.linksLeft > 0) push(delay(), "links", id);
    else maybeDone(batch);
  };

  /**
   * Links have just reached their shards (`deliverRun`): count them, with an acknowledgment
   * each, and give the shards that got new URLs a chance to hand them out.
   */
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

  /** `perLink` mode: one link arrives. A shard with no owner loses it, and the worker sends again. */
  const link = (slot: number): void => {
    const key = pool.a(slot);
    const depth = pool.b(slot);
    const id = pool.c(slot);
    const number = numberOf(key);
    const code = codeOf(key);
    const shard = shardOf(frontier, number, code);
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
    oneNumber[0] = number;
    oneCode[0] = code;
    deliverRun(frontier, oneNumber, oneCode, 0, 1, depth, active, delivery);
    settle();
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
    // Links for a shard with no owner collect here, for the next try.
    const kept: number[] = [];
    delivery.kept = kept;
    if (batch.undelivered === undefined) {
      // Each URL's links arrive one link depth below the URL: first the links to deliver, then
      // the links to URLs their fetch found already seen.
      const { result, first } = batch.work!;
      const { count, depths } = batch;
      deliverLinks(
        frontier,
        result.linkNumber,
        result.linkCode,
        result.linkEnd,
        first,
        count,
        depths,
        active,
        delivery,
      );
      countRun(
        frontier,
        result.seenShard,
        first === 0 ? 0 : result.seenEnd[first - 1],
        result.seenEnd[first + count - 1],
        active,
        delivery,
      );
    } else {
      // A loop over the links kept by an earlier try: rare, so one link at a time.
      const waiting = batch.undelivered;
      for (let l = 0; l < waiting.length; l += 3) {
        oneNumber[0] = waiting[l];
        oneCode[0] = waiting[l + 1];
        deliverRun(frontier, oneNumber, oneCode, 0, 1, waiting[l + 2], active, delivery);
      }
    }
    stats.linkResends += kept.length / 3;
    batch.undelivered = kept;
    batch.linksLeft = kept.length / 3;
    settle();
    if (kept.length > 0) push(config.retryDelay + delay(), "links", id);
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
    if (batch.outstanding > 0 || batch.linksLeft > 0) stats.unackedAtDone++;
    forget(id);
    if (!batch.expired) {
      finish(frontier, shard, batch.count);
      // A loop over the batch's URLs, as in `expire`.
      for (let i = 0; i < batch.count; i++) {
        if (batch.codes[i] === ASSET_CODE) stats.assetsDone++;
      }
      // Each URL is done once, so its bytes count once, however often workers fetched it.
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
    reportBusy[shard] = frontier.pending[shard] + frontier.leased[shard];
    reportReceived[shard] = frontier.received[shard];
    reportDone[shard] = frontier.done[shard];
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
        // Nothing reads an abandoned batch's fetch result again.
        batch.work = undefined;
        if (batch.expired) forget(id);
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
  offer(frontier, 0, ASSET_CODE, 0);
  for (let node = 0; node < n; node++) {
    if (online[node] === 1) push(delay(), "request", node);
  }
  push(config.snapshotEvery, "tick", 0);

  /** Stop the run if it has passed a limit of the machine. */
  const checkLimits = (): void => {
    if ((performance.now() - started) / 1000 > config.wallLimit) stats.stoppedBy = "wallLimit";
    if (stats.events % MEMORY_EVERY !== 0) return;
    stats.peakRss = Math.max(stats.peakRss, Deno.memoryUsage().rss);
    if (stats.peakRss > config.memoryLimit) stats.stoppedBy = "memoryLimit";
  };

  // The simulation's hot path stays a loop: each step depends on the last.
  const event: QueuedEvent = { time: 0, kind: 0, node: 0 };
  while (
    group.completedAt === undefined && stats.stoppedBy === undefined && queue.popInto(event) &&
    event.time <= config.timeLimit
  ) {
    now = event.time;
    stats.events++;
    const from = config.profile ? performance.now() : 0;
    if (event.kind === CHURN_CODE.goOffline) {
      churn!.apply(event);
      wentOffline(event.node);
    } else if (event.kind === CHURN_CODE.goOnline) {
      churn!.apply(event);
      cameOnline(event.node);
    } else {
      handlers[event.kind](event.node);
    }
    if (config.profile) kindMillis[event.kind] += performance.now() - from;
    if (stats.events % CLOCK_EVERY === 0) checkLimits();
  }

  if (config.profile) {
    const named: [CrawlEvent | "churn", number][] = [
      ["churn", kindMillis[CHURN_CODE.goOffline] + kindMillis[CHURN_CODE.goOnline]],
      ...(Object.keys(KIND) as CrawlEvent[]).map((kind): [CrawlEvent, number] => [
        kind,
        kindMillis[KIND[kind]],
      ]),
    ];
    stats.loopSeconds = Object.fromEntries(named.map(([kind, ms]) => [kind, ms / 1000]));
  }
  OUTCOMES.forEach((outcome, code) => (stats.outcomes[outcome] = outcomeCounts[code]));
  SKIP_REASONS.forEach((reason, code) => (stats.skips[reason] = skipCounts[code]));
  stats.completedAt = group.completedAt;
  const total = (perShard: Float64Array): number => perShard.reduce((sum, value) => sum + value, 0);
  stats.unfinished = total(frontier.pending) + total(frontier.leased);
  // A URL is done once, so every fetch beyond one per URL done is a duplicate, apart from the
  // fetches of batches whose workers still hold them.
  const done = total(frontier.done);
  const inHand = batches.values()
    .filter((batch) => !batch.abandoned && !batch.expired)
    .reduce((sum, batch) => sum + (batch.fetchedAll ? batch.count : batch.next), 0);
  stats.duplicateFetches = stats.fetches - done - inHand;
  stats.linksReceived = total(frontier.received);
  stats.shardStall += active.reduce(
    (sum, up, shard) => sum + (up === 1 ? 0 : now - inactiveSince[shard]),
    0,
  );
  stats.otherUrls = frontier.others.size;
  stats.pendingPeak = frontier.pendingPeak;
  const memory = Deno.memoryUsage();
  stats.memoryBytes = memory.heapUsed + memory.external;
  stats.peakRss = Math.max(stats.peakRss, memory.rss);
  stats.seconds = (performance.now() - started) / 1000;
  return stats;
}
