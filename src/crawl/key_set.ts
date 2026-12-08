/**
 * The seen-set of the URLs that are not assets (ADR-0008): an open-addressing hash set of compact
 * keys in two typed arrays, five bytes a slot. A slot holds a key's number and its code; code 0
 * marks an empty slot, since only an asset's key has code 0 and assets do not come here: their
 * ids index a bitset directly (src/crawl/frontier.ts).
 */
import { mix32 } from "../corpus/hash.ts";

/** The set grows before its slots are this full, which keeps probe runs short. */
const MAX_LOAD = 0.7;

export class KeySet {
  #numbers: Uint32Array;
  /** Each slot's code, or 0 for an empty slot. */
  #tags: Uint8Array;
  #size = 0;

  /** A set with room for `expected` keys before it has to grow. */
  constructor(expected: number) {
    const capacity = Math.max(16, Math.ceil(expected / MAX_LOAD));
    this.#numbers = new Uint32Array(capacity);
    this.#tags = new Uint8Array(capacity);
  }

  get size(): number {
    return this.#size;
  }

  /** Bytes the set's arrays hold. */
  get bytes(): number {
    return this.#numbers.byteLength + this.#tags.byteLength;
  }

  /** The slot that holds a key, or the empty slot where the key would go. */
  #slot(number: number, code: number): number {
    const numbers = this.#numbers;
    const tags = this.#tags;
    const capacity = tags.length;
    // A probe loop: each step looks at the next slot until the key or a gap turns up.
    let slot = mix32(number ^ Math.imul(code, 0x85ebca6b)) % capacity;
    for (;;) {
      const tag = tags[slot];
      if (tag === 0 || (tag === code && numbers[slot] === number)) return slot;
      slot = slot + 1 === capacity ? 0 : slot + 1;
    }
  }

  /** Add a key; returns whether it was new. */
  add(number: number, code: number): boolean {
    if (this.#size + 1 > this.#tags.length * MAX_LOAD) this.#grow();
    const slot = this.#slot(number, code);
    if (this.#tags[slot] !== 0) return false;
    this.#numbers[slot] = number;
    this.#tags[slot] = code;
    this.#size++;
    return true;
  }

  has(number: number, code: number): boolean {
    return this.#tags[this.#slot(number, code)] !== 0;
  }

  /**
   * Read the slot where a key's probe starts, and return what it holds. The value means nothing;
   * the read brings the slot's memory into the processor's cache ahead of an `add` (ADR-0008).
   */
  touch(number: number, code: number): number {
    const slot = mix32(number ^ Math.imul(code, 0x85ebca6b)) % this.#tags.length;
    return this.#tags[slot] ^ this.#numbers[slot];
  }

  #grow(): void {
    const numbers = this.#numbers;
    const tags = this.#tags;
    this.#numbers = new Uint32Array(2 * numbers.length);
    this.#tags = new Uint8Array(2 * tags.length);
    // A loop over the old slots: each kept key goes to its place in the new arrays.
    for (let old = 0; old < tags.length; old++) {
      if (tags[old] === 0) continue;
      const slot = this.#slot(numbers[old], tags[old]);
      this.#numbers[slot] = numbers[old];
      this.#tags[slot] = tags[old];
    }
  }
}
