/** Types for src/crawl/link_store.ts. */

/**
 * A run of memory that many link records share: each link's number, code and depth, and the
 * shards of links to URLs already seen. A chunk goes back for reuse once every record in it is
 * free.
 */
export interface StoreChunk {
  numbers: Uint32Array;
  codes: Uint8Array;
  depths: Uint8Array;
  shards: Uint16Array;
  /** Links and shards written so far. */
  links: number;
  shardsUsed: number;
  /** Records in the chunk not yet freed. */
  live: number;
}
