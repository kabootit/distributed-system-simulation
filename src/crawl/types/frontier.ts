/** Types for src/crawl/frontier.ts. */
import type { Corpus } from "../../corpus/types/assets.ts";

/** Where a URL stands in the crawl. */
export type UrlState = "unseen" | "pending" | "leased" | "done";

/** One frontier shard's queue and counters; its seen-set lives in the frontier's state arrays. */
export interface Shard {
  /** Pending URL keys, one queue per link depth. */
  pending: number[][];
  /** For each depth, the index of the next key to hand out. */
  cursor: number[];
  pendingCount: number;
  leasedCount: number;
  /** Links received, new or already seen. */
  received: number;
  /** URLs finished. */
  done: number;
}

/**
 * The frontier and seen-set of every shard. A URL is a key: an asset's id for its canonical URL,
 * or a number from `assetCount` up for any other URL, in the order first seen. Asset keys keep
 * their state in one byte each, so a billion assets take a gigabyte and no strings.
 */
export interface Frontier {
  corpus: Corpus;
  shards: Shard[];
  /** One byte per asset id: the URL's state, and a flag once any worker has fetched it. */
  assetState: Uint8Array;
  /** The canonical URLs that are not assets; key `assetCount + i` is `otherUrls[i]`. */
  otherUrls: string[];
  otherKeys: Map<string, number>;
  otherState: number[];
  /** Pending URLs across all shards, now and at its highest. */
  pendingNow: number;
  pendingPeak: number;
}
