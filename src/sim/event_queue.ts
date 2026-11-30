/**
 * The discrete-event queue (ADR-0002): a binary min-heap over parallel typed arrays, ordered by
 * virtual time and then by insertion, so equal times come out in the order they went in and a run
 * is deterministic. No object per event: the hot loop reuses one `QueuedEvent`.
 */
import type { QueuedEvent } from "./types/event_queue.ts";

export class EventQueue {
  #time: Float64Array;
  #seq: Float64Array;
  #kind: Uint8Array;
  #node: Uint32Array;
  #size = 0;
  #nextSeq = 0;

  constructor(capacity = 1024) {
    this.#time = new Float64Array(capacity);
    this.#seq = new Float64Array(capacity);
    this.#kind = new Uint8Array(capacity);
    this.#node = new Uint32Array(capacity);
  }

  get size(): number {
    return this.#size;
  }

  /** Bytes the queue's arrays hold, for the memory measurement. */
  get bytes(): number {
    return this.#time.byteLength + this.#seq.byteLength + this.#kind.byteLength +
      this.#node.byteLength;
  }

  push(time: number, kind: number, node: number): void {
    if (this.#size === this.#time.length) this.#grow();
    this.#time[this.#size] = time;
    this.#seq[this.#size] = this.#nextSeq++;
    this.#kind[this.#size] = kind;
    this.#node[this.#size] = node;
    this.#siftUp(this.#size++);
  }

  /** Move the earliest event into `out`; false when the queue is empty. */
  popInto(out: QueuedEvent): boolean {
    if (this.#size === 0) return false;
    out.time = this.#time[0];
    out.kind = this.#kind[0];
    out.node = this.#node[0];
    this.#size--;
    if (this.#size > 0) {
      this.#move(this.#size, 0);
      this.#siftDown(0);
    }
    return true;
  }

  #before(a: number, b: number): boolean {
    return this.#time[a] < this.#time[b] ||
      (this.#time[a] === this.#time[b] && this.#seq[a] < this.#seq[b]);
  }

  #move(from: number, to: number): void {
    this.#time[to] = this.#time[from];
    this.#seq[to] = this.#seq[from];
    this.#kind[to] = this.#kind[from];
    this.#node[to] = this.#node[from];
  }

  // Plain temporaries, not destructuring: a destructuring swap allocates an array per call, and
  // this runs on every step of every sift.
  #swap(a: number, b: number): void {
    const time = this.#time[a];
    const seq = this.#seq[a];
    const kind = this.#kind[a];
    const node = this.#node[a];
    this.#move(b, a);
    this.#time[b] = time;
    this.#seq[b] = seq;
    this.#kind[b] = kind;
    this.#node[b] = node;
  }

  // The sift loops stay loops: each step depends on the one before, and this is the hot path.
  #siftUp(i: number): void {
    for (let child = i; child > 0;) {
      const parent = (child - 1) >> 1;
      if (!this.#before(child, parent)) return;
      this.#swap(child, parent);
      child = parent;
    }
  }

  #siftDown(i: number): void {
    for (let parent = i;;) {
      const left = 2 * parent + 1;
      const right = left + 1;
      const first = right < this.#size && this.#before(right, left) ? right : left;
      if (first >= this.#size || !this.#before(first, parent)) return;
      this.#swap(first, parent);
      parent = first;
    }
  }

  #grow(): void {
    const capacity = this.#time.length * 2;
    const grown = <T extends Float64Array | Uint8Array | Uint32Array>(
      old: T,
      make: (n: number) => T,
    ): T => {
      const next = make(capacity);
      next.set(old);
      return next;
    };
    this.#time = grown(this.#time, (n) => new Float64Array(n));
    this.#seq = grown(this.#seq, (n) => new Float64Array(n));
    this.#kind = grown(this.#kind, (n) => new Uint8Array(n));
    this.#node = grown(this.#node, (n) => new Uint32Array(n));
  }
}
