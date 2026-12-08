/** Types for src/crawl/crawl.ts. */
import type { CrawlRules, FetchOutcome, SkipReason } from "./canonical.ts";
import type { BatchWork, FetchMode } from "./fetch_work.ts";

/**
 * How the simulation carries a batch's work: `perLink` gives every fetch, link and acknowledgment
 * its own event (full fidelity); `batched` gives a batch one event for its fetches, one for its
 * links and one for their acknowledgment, with the same counts.
 */
export type EventMode = "perLink" | "batched";

/** The crawl's run variables (ADR-0005, ADR-0006, ADR-0007). Times are virtual microseconds. */
export interface CrawlConfig {
  /** Frontier shards (`frontierShards`). */
  shards: number;
  /** URLs a shard leases to a worker at once (`crawlBatchSize`). */
  batchSize: number;
  /** How long a worker has to finish a batch before the shard issues it again (`batchLease`). */
  batchLease: number;
  /** How long an owner may be offline before the group may grant its shard elsewhere (`shardLease`). */
  shardLease: number;
  /** How long a new owner takes to rebuild the shard from its log, as a model. */
  replayDelay: number;
  /** Members of the coordination group (`coordinationGroupSize`). */
  groupSize: number;
  /** Time between the group's termination snapshots (`snapshotInterval`). */
  snapshotEvery: number;
  /** How long a sender waits before sending a lost message again. */
  retryDelay: number;
  /** How long an idle worker waits before asking its shard again. */
  parkTimeout: number;
  eventMode: EventMode;
  /** How a fetch gets its answer and links: by URL text, or from the generator's numbers. */
  work: FetchMode;
  /** In `ids` mode: the share of URLs also fetched by text, which must agree (`sliceShare`). */
  sampleShare: number;
  /** Whether nodes churn; without churn every node stays online. */
  churn: boolean;
  /** The run stops here, in virtual time, if the completion signal has not come. */
  timeLimit: number;
  /** The run stops past this many seconds of wall time, or this many bytes of resident memory. */
  wallLimit: number;
  memoryLimit: number;
  /** Whether to time the loop's work by kind of event, at the cost of two clock reads an event. */
  profile: boolean;
  rules: CrawlRules;
}

/**
 * The crawl's timers of fixed length, each with a lane of its own in the event queue: a batch's
 * lease, and a parked worker's wait.
 */
export type TimerLane = "expire" | "park";

/**
 * What a loop thread of the windowed crawl does in each window, for its profile: run its events,
 * exchange work with the fetch threads, meet the other loop threads, and take its mail.
 */
export type WindowPhase = "events" | "fetchRing" | "meet" | "mail";

/** A limit of the machine that stopped a crawl before its completion signal. */
export type StopReason = "wallLimit" | "memoryLimit";

/** The events the crawl puts on the queue, beside churn's. */
export type CrawlEvent =
  | "request"
  | "batch"
  | "fetched"
  | "link"
  | "ack"
  | "links"
  | "acks"
  | "done"
  | "expire"
  | "park"
  | "elect"
  | "group"
  | "activate"
  | "tick"
  | "poll"
  | "report";

/**
 * One leased batch of URLs, as its shard and its worker see it. Its first four fields are a
 * fetch request: the URLs' keys and link depths.
 */
export interface Batch {
  count: number;
  numbers: Uint32Array<ArrayBuffer>;
  codes: Uint8Array<ArrayBuffer>;
  depths: Uint8Array<ArrayBuffer>;
  id: number;
  shard: number;
  worker: number;
  /** The next URL to fetch. */
  next: number;
  fetchedAll: boolean;
  /** Link acknowledgments the worker still waits for. */
  outstanding: number;
  doneSent: boolean;
  /** The shard's side: the lease ran out and the URLs went back to pending. */
  expired: boolean;
  /** The worker's side: it went offline with the batch in hand. */
  abandoned: boolean;
  /** In `batched` mode: the result of the batch's fetches, once the worker has made them. */
  work: BatchWork | undefined;
  /** Bytes of the assets among the URLs fetched so far, counted when the batch is done. */
  bytes: number;
  /** In `batched` mode: followed links not yet delivered to their shards. */
  linksLeft: number;
  /**
   * In `batched` mode, after a first delivery: the links whose shard had no owner then, as
   * number, code and depth, three entries a link. Undefined before the first delivery, when the
   * links are still those of `work`.
   */
  undelivered: number[] | undefined;
  /** When the worker's current fetch event started and when it ends; 0 before the batch arrives. */
  fetchStart: number;
  fetchEnd: number;
}

/** What a crawl run observed. */
export interface CrawlStats {
  /** Virtual time of the completion signal, if it came. */
  completedAt: number | undefined;
  /** Reachable assets, from the corpus: the crawl's target. */
  reachable: number;
  /** Assets done when the run stopped. */
  assetsDone: number;
  /** URLs still pending or leased when the run stopped; any at completion is an early signal. */
  unfinished: number;
  fetches: number;
  /**
   * Fetches beyond one for each URL done or still in a worker's hands when the run stopped. Once
   * the crawl completes, that is every fetch of a URL some worker had fetched before.
   */
  duplicateFetches: number;
  /** Stored pages that are not assets: trap pages inside the depth limit. */
  storedOther: number;
  /** Distinct URLs seen that are not assets. */
  otherUrls: number;
  /** The deepest link depth at which a worker fetched an asset: the depth limit's headroom. */
  deepestAsset: number;
  outcomes: Record<FetchOutcome, number>;
  skips: Record<SkipReason, number>;
  linksFound: number;
  linksSent: number;
  linksReceived: number;
  linksNew: number;
  linkResends: number;
  batches: number;
  batchesExpired: number;
  /**
   * Done reports that arrived while a link of their batch was still unacknowledged. The completion
   * signal relies on this never happening, so it must stay 0.
   */
  unackedAtDone: number;
  ownerChanges: number;
  /** Total time shards spent without an active owner, summed over shards. */
  shardStall: number;
  /** Times the group could not answer for want of a majority. */
  groupRetries: number;
  /** Protocol messages: batches, links, acknowledgments, done reports, polls and reports. */
  messages: number;
  /** Simulation events processed, churn's included. */
  events: number;
  snapshots: number;
  pendingPeak: number;
  /**
   * Heap and buffer bytes the process held when the crawl ended, its frontier still alive: an
   * upper bound on the crawl's state, since it includes memory not yet collected.
   */
  memoryBytes: number;
  /** Bytes of the assets fetched, each asset counted once. */
  bytesFetched: number;
  /**
   * Links sent whose target a fetch found already seen, so that they reached the loop as a shard
   * to count and not as a key to look up. How many depends on when each fetch ran.
   */
  linksSeenAhead: number;
  /** URLs fetched both by ids and by text, and how many of them disagreed; both 0 in `text` mode. */
  sampled: number;
  mismatches: number;
  /** Times a loop thread had to wait for a fetch thread's result; 0 with no fetch threads. */
  resultWaits: number;
  /** The most resident memory the process held at any check, in bytes. */
  peakRss: number;
  /** Set when a limit of the machine stopped the run. */
  stoppedBy: StopReason | undefined;
  /**
   * With `profile` on: the loop's wall seconds by kind of event, with churn under `churn`; from
   * the windowed engine, loop thread 0's wall seconds by phase of a window. Empty otherwise.
   */
  loopSeconds: Partial<Record<CrawlEvent | "churn" | WindowPhase, number>>;
  /** Wall time, in seconds. */
  seconds: number;
}
