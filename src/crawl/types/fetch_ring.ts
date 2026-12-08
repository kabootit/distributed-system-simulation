/** Types for src/crawl/fetch_ring.ts. */
import type { CorpusConfig } from "../../corpus/types/config.ts";
import type { CrawlRules } from "./canonical.ts";
import type { FetchResult } from "./fetch_work.ts";

/** How large the slots of a fetch share are. */
export interface FetchSizes {
  /** Slots: groups a loop thread can have out with the fetch threads at once. */
  slots: number;
  /** URLs a group holds at most. */
  urls: number;
  /** Followed links a group's result holds at most. */
  links: number;
}

/**
 * The memory one loop thread shares with the fetch threads: a table of slots. A slot carries one
 * group of URLs out and its result back. Its state says whose turn it is: free, ready for a
 * fetch thread, taken by one, or done and waiting for the loop thread.
 */
export interface FetchShare {
  sizes: FetchSizes;
  /** 32-bit integers: each slot's state, then a count of results done, which the loop waits on. */
  states: SharedArrayBuffer;
  /** A group's URLs: each key's number, code and depth. */
  numbers: SharedArrayBuffer;
  codes: SharedArrayBuffer;
  depths: SharedArrayBuffer;
  /** 32-bit integers per slot: how many URLs and batches, then where each batch ends. */
  shape: SharedArrayBuffer;
  /** 64-bit floats per slot: four counts of the result, then each batch's totals. */
  totals: SharedArrayBuffer;
  /** Per URL: where its links to deliver end, and where its links to seen targets end. */
  linkEnd: SharedArrayBuffer;
  seenEnd: SharedArrayBuffer;
  /** The result's two link streams. */
  linkNumber: SharedArrayBuffer;
  linkCode: SharedArrayBuffer;
  seenShard: SharedArrayBuffer;
}

/** What a fetch thread needs: plain data, every loop thread's share, and the shared counters. */
export interface FetchThreadSetup {
  corpus: CorpusConfig;
  rules: CrawlRules;
  sampleShare: number;
  /** The frontier's seen bits and its shard count. */
  seen: Uint32Array;
  shards: number;
  shares: FetchShare[];
  /** 32-bit integers: a count of groups submitted, which idle fetch threads wait on. */
  work: SharedArrayBuffer;
}

/** A group a loop thread has out or back: its slot while out, its result once back. */
export interface RingGroup {
  /** Batches of the group the loop has not released. */
  holders: number;
  result: FetchResult | undefined;
}

/** Where a batch sits in its group. */
export interface RingPlace {
  group: number;
  batch: number;
  first: number;
}
