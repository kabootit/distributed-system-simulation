/**
 * A first-in, first-out queue of compact keys (ADR-0008), five bytes a key: the frontier keeps one
 * per shard and link depth. Keys sit in fixed chunks of typed arrays; a drained chunk goes back
 * to a pool that every queue shares, so a billion pending URLs cost no object each and the
 * memory follows the queues' total length.
 */
import type { Chunk } from "./types/key_queue.ts";

/** Keys in a chunk. */
export const CHUNK_KEYS = 512;

/** How many drained chunks a queue may keep at its front before it drops them from its list. */
const DRAINED_LIMIT = 64;

/** What a queue with no chunk yet holds in place of its last chunk's arrays. */
const NO_NUMBERS = new Uint32Array(0);
const NO_CODES = new Uint8Array(0);

/** Chunks that queues have drained, ready for reuse. */
export class ChunkPool {
  #free: Chunk[] = [];

  take(): Chunk {
    return this.#free.pop() ??
      { numbers: new Uint32Array(CHUNK_KEYS), codes: new Uint8Array(CHUNK_KEYS) };
  }

  give(chunk: Chunk): void {
    this.#free.push(chunk);
  }
}

export class KeyQueue {
  #pool: ChunkPool;
  #chunks: Chunk[] = [];
  /** The index of the chunk that holds the oldest key. */
  #first = 0;
  /** Where the oldest key sits in its chunk, and where the next key goes in the last chunk. */
  #head = 0;
  #tail = CHUNK_KEYS;
  #length = 0;
  /** The last chunk's arrays, held here so a push reaches them in one step. */
  #tailNumbers: Uint32Array = NO_NUMBERS;
  #tailCodes: Uint8Array = NO_CODES;

  constructor(pool: ChunkPool) {
    this.#pool = pool;
  }

  get length(): number {
    return this.#length;
  }

  /** Add a key at the back. */
  push(number: number, code: number): void {
    if (this.#tail === CHUNK_KEYS) {
      const chunk = this.#pool.take();
      this.#chunks.push(chunk);
      this.#tailNumbers = chunk.numbers;
      this.#tailCodes = chunk.codes;
      this.#tail = 0;
    }
    this.#tailNumbers[this.#tail] = number;
    this.#tailCodes[this.#tail++] = code;
    this.#length++;
  }

  /** Move the oldest key into `numbers[at]` and `codes[at]`. The queue must not be empty. */
  shiftInto(numbers: Uint32Array, codes: Uint8Array, at: number): void {
    const chunk = this.#chunks[this.#first];
    numbers[at] = chunk.numbers[this.#head];
    codes[at] = chunk.codes[this.#head++];
    this.#length--;
    if (this.#length === 0) {
      // Empty: every chunk goes back, the last one included.
      this.#pool.give(chunk);
      this.#chunks.length = 0;
      this.#first = 0;
      this.#head = 0;
      this.#tail = CHUNK_KEYS;
    } else if (this.#head === CHUNK_KEYS) {
      this.#pool.give(chunk);
      this.#head = 0;
      if (++this.#first === DRAINED_LIMIT) {
        this.#chunks.splice(0, DRAINED_LIMIT);
        this.#first = 0;
      }
    }
  }
}
