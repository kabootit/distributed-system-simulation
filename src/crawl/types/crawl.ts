/** Types for src/crawl/crawl.ts. */
import type { CrawlRules, FetchOutcome, SkipReason } from "./canonical.ts";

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
  /** Whether nodes churn; without churn every node stays online. */
  churn: boolean;
  /** The run stops here if the completion signal has not come. */
  timeLimit: number;
  rules: CrawlRules;
}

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

/** One leased batch of URLs, as its shard and its worker see it. */
export interface Batch {
  id: number;
  shard: number;
  worker: number;
  keys: number[];
  depths: number[];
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
  /** In `batched` mode: the links found, not yet delivered. */
  linkKeys: number[];
  linkDepths: number[];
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
  /** Fetches of a URL some worker had fetched before. */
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
  /** Wall time, in seconds. */
  seconds: number;
}
