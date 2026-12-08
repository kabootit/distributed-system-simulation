/** Types for src/crawl/key_queue.ts. */

/** A fixed run of queued keys: each key's number and its code, side by side. */
export interface Chunk {
  numbers: Uint32Array;
  codes: Uint8Array;
}
