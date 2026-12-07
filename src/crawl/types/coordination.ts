/** Types for src/crawl/coordination.ts. */

/**
 * The coordination group, as a model (ADR-0006): a few member nodes that answer only while a
 * majority of them is online, one fencing token per shard, and the completion watermark.
 */
export interface Group {
  members: Uint32Array;
  /** The latest fencing token granted for each shard; 0 before the first grant. */
  tokens: Uint32Array;
  /** The virtual time the group recorded the crawl's completion, once it has. */
  completedAt: number | undefined;
  /**
   * Each shard's quiet interval, in snapshot rounds: `quietFrom` is the round of the first of its
   * idle reports with the counters it still has (Infinity when its last report was busy, or it
   * has none), and `quietTo` the round of its latest report (-1 before any).
   */
  quietFrom: Float64Array;
  quietTo: Float64Array;
  /** The counters of each shard's latest report: links received and URLs finished. */
  lastReceived: Float64Array;
  lastDone: Float64Array;
}
