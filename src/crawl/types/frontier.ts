/** Types for src/crawl/frontier.ts. */
import type { Corpus } from "../../corpus/types/assets.ts";
import type { ChunkPool, KeyQueue } from "../key_queue.ts";
import type { KeySet } from "../key_set.ts";

/**
 * What delivering links to their shards did: a running record, which the caller resets. Links
 * whose shard has no owner are not delivered; they wait in `kept`.
 */
export interface Delivery {
  /** Links that reached their shard. */
  delivered: number;
  /** Of those, links to a URL not seen before. */
  fresh: number;
  /**
   * Links not delivered: number, code and depth, three entries a link. A link whose target was
   * already seen is its shard under the code `SEEN_LINK`.
   */
  kept: number[];
  /** Shards that got a new URL, in the order first touched, and a mark for each such shard. */
  touched: number[];
  isTouched: Uint8Array;
  /**
   * A value with no meaning: what a delivery read ahead to bring memory into the processor's
   * cache. Keeping it stops those reads from being optimized away.
   */
  warmed: number;
}

/**
 * The frontier and seen-set of every shard (ADR-0005, ADR-0008). A URL is a compact key
 * (src/crawl/keys.ts). An asset's key is its id, and its state is one bit, so a billion assets
 * take 125 MB and no strings. Every other URL's key sits in a hash set. What a shard holds sits
 * in arrays with one entry per shard, so the hot paths touch no object per shard.
 */
export interface Frontier {
  corpus: Corpus;
  shardCount: number;
  /** Per shard: URLs pending, URLs leased to workers, and URLs finished. */
  pending: Float64Array;
  leased: Float64Array;
  done: Float64Array;
  /** Per shard: links received, new or already seen. */
  received: Float64Array;
  /**
   * Pending URL keys: one queue per shard and link depth, at `shard × QUEUE_DEPTHS + depth`,
   * undefined until a URL first needs it.
   */
  queues: (KeyQueue | undefined)[];
  /** Per shard: the deepest link depth it has queued a URL at, which bounds a lease's search. */
  deepest: Uint8Array;
  /**
   * Each shard's stage: its newest pending keys, a few per shard, on their way to its queues.
   * `staged` counts a shard's staged keys; the other arrays hold each one's number, code and
   * depth, shard after shard.
   */
  staged: Uint8Array;
  stageNumber: Uint32Array;
  stageCode: Uint8Array;
  stageDepth: Uint8Array;
  /**
   * One bit per asset id, in shared memory: some link to the asset has reached its shard. Only
   * the frontier's thread sets bits, and none is ever cleared; fetch threads read them.
   */
  seen: Uint32Array;
  /** The keys that are not assets. */
  others: KeySet;
  /** The canonical URLs of no known shape, kept as text; such a key's number indexes this. */
  otherUrls: string[];
  otherIndex: Map<string, number>;
  /** Drained queue chunks, shared by every queue. */
  chunks: ChunkPool;
  /** Pending URLs across all shards, now and at its highest. */
  pendingNow: number;
  pendingPeak: number;
}

/** The keys a shard leases out in one batch: each key's two parts and its link depth. */
export interface LeasedKeys {
  numbers: Uint32Array<ArrayBuffer>;
  codes: Uint8Array<ArrayBuffer>;
  depths: Uint8Array<ArrayBuffer>;
}
