/**
 * Where a loop thread keeps the link records it has received until they arrive in virtual time
 * (ADR-0008). A record is one batch's links for this thread's shards: the links to deliver, each
 * with its depth, and the shards of the links to URLs already seen. A mailbox holds a record
 * only until the threads meet again, so the store copies it out, into chunks of memory that
 * many records share and that go back for reuse when their records are freed. A record costs
 * no object and no allocation of its own.
 */
import type { Mailbox } from "../sim/mailbox.ts";
import type { MailRecord } from "../sim/types/mailbox.ts";
import type { StoreChunk } from "./types/link_store.ts";

/** Links and shards a chunk holds; a record with more gets a chunk of its own size. */
const CHUNK_LINKS = 1 << 16;
const CHUNK_SHARDS = 1 << 18;

/** Records a store starts with room for. */
const SLOTS = 1 << 12;

function createChunk(links: number, shards: number): StoreChunk {
  return {
    numbers: new Uint32Array(links),
    codes: new Uint8Array(links),
    depths: new Uint8Array(links),
    shards: new Uint16Array(shards),
    links: 0,
    shardsUsed: 0,
    live: 0,
  };
}

export class LinkStore {
  #current = createChunk(CHUNK_LINKS, CHUNK_SHARDS);
  #spare: StoreChunk[] = [];
  #free: number[] = [];
  #next = 0;
  /** Per record: its chunk, where its runs sit there, and the three numbers it carries. */
  #chunks: (StoreChunk | undefined)[] = [];
  #linkFrom = new Uint32Array(SLOTS);
  #linkCount = new Uint32Array(SLOTS);
  #shardFrom = new Uint32Array(SLOTS);
  #shardCount = new Uint32Array(SLOTS);
  #a = new Float64Array(SLOTS);
  #b = new Float64Array(SLOTS);
  #c = new Float64Array(SLOTS);

  /**
   * Copy a mailbox record's links and shorts into the store, with its numbers `a`, `b` and `c`.
   * A link's 16 bits beside its number are its code, then its depth. Returns the record's slot.
   */
  put(mailbox: Mailbox, record: MailRecord): number {
    const { linkCount, shortCount } = record;
    if (
      this.#current.links + linkCount > this.#current.numbers.length ||
      this.#current.shardsUsed + shortCount > this.#current.shards.length
    ) {
      this.#retire(this.#current);
      this.#current = linkCount > CHUNK_LINKS || shortCount > CHUNK_SHARDS
        ? createChunk(Math.max(CHUNK_LINKS, linkCount), Math.max(CHUNK_SHARDS, shortCount))
        : this.#spare.pop() ?? createChunk(CHUNK_LINKS, CHUNK_SHARDS);
    }
    const chunk = this.#current;
    const slot = this.#free.pop() ?? this.#next++;
    if (slot === this.#a.length) this.#grow();
    // Loops, not `set` on views: a record is a few dozen links, and every record passes here.
    const { numbers, metas, shorts } = mailbox;
    for (let i = 0; i < linkCount; i++) {
      const meta = metas[record.linkFrom + i];
      chunk.numbers[chunk.links + i] = numbers[record.linkFrom + i];
      chunk.codes[chunk.links + i] = meta & 0xff;
      chunk.depths[chunk.links + i] = meta >>> 8;
    }
    for (let i = 0; i < shortCount; i++) {
      chunk.shards[chunk.shardsUsed + i] = shorts[record.shortFrom + i];
    }
    this.#chunks[slot] = chunk;
    this.#linkFrom[slot] = chunk.links;
    this.#linkCount[slot] = linkCount;
    this.#shardFrom[slot] = chunk.shardsUsed;
    this.#shardCount[slot] = shortCount;
    this.#a[slot] = record.a;
    this.#b[slot] = record.b;
    this.#c[slot] = record.c;
    chunk.links += linkCount;
    chunk.shardsUsed += shortCount;
    chunk.live++;
    return slot;
  }

  chunk(slot: number): StoreChunk {
    return this.#chunks[slot]!;
  }

  linkFrom(slot: number): number {
    return this.#linkFrom[slot];
  }

  linkCount(slot: number): number {
    return this.#linkCount[slot];
  }

  shardFrom(slot: number): number {
    return this.#shardFrom[slot];
  }

  shardCount(slot: number): number {
    return this.#shardCount[slot];
  }

  a(slot: number): number {
    return this.#a[slot];
  }

  b(slot: number): number {
    return this.#b[slot];
  }

  c(slot: number): number {
    return this.#c[slot];
  }

  /** Records held now. */
  get held(): number {
    return this.#next - this.#free.length;
  }

  /** Give a record's slot back, and its chunk too once the chunk's last record is freed. */
  free(slot: number): void {
    const chunk = this.#chunks[slot]!;
    this.#chunks[slot] = undefined;
    this.#free.push(slot);
    if (--chunk.live === 0 && chunk !== this.#current) this.#recycle(chunk);
  }

  /** A chunk is full: it goes back for reuse now if nothing in it is live, or when that comes. */
  #retire(chunk: StoreChunk): void {
    if (chunk.live === 0) this.#recycle(chunk);
  }

  #recycle(chunk: StoreChunk): void {
    // A chunk made larger for one record is not kept.
    if (chunk.numbers.length !== CHUNK_LINKS || chunk.shards.length !== CHUNK_SHARDS) return;
    chunk.links = 0;
    chunk.shardsUsed = 0;
    this.#spare.push(chunk);
  }

  #grow(): void {
    const grown = <T extends Uint32Array | Float64Array>(old: T, make: (n: number) => T): T => {
      const next = make(2 * old.length);
      next.set(old);
      return next;
    };
    this.#linkFrom = grown(this.#linkFrom, (n) => new Uint32Array(n));
    this.#linkCount = grown(this.#linkCount, (n) => new Uint32Array(n));
    this.#shardFrom = grown(this.#shardFrom, (n) => new Uint32Array(n));
    this.#shardCount = grown(this.#shardCount, (n) => new Uint32Array(n));
    this.#a = grown(this.#a, (n) => new Float64Array(n));
    this.#b = grown(this.#b, (n) => new Float64Array(n));
    this.#c = grown(this.#c, (n) => new Float64Array(n));
  }
}
