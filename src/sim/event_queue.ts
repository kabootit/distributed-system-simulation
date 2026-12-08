/**
 * The discrete-event queue (ADR-0002): a binary min-heap over parallel typed arrays, ordered by
 * virtual time and then by insertion, so equal times come out in the order they went in and a run
 * is deterministic. No object per event: the hot loop reuses one `QueuedEvent`.
 *
 * Beside the heap the queue can hold lanes (ADR-0008). A lane takes events whose times never go
 * down from one push to the next, such as timers of one fixed length, and keeps them first in,
 * first out. Events leave the queue in the same order whether they sit in the heap or in a lane;
 * a lane only keeps long-lived timers from making the heap large and slow.
 */
import type { QueuedEvent } from "./types/event_queue.ts";

/** A first-in, first-out run of events in typed arrays, as a ring that doubles when full. */
class Lane {
  time: Float64Array;
  seq: Float64Array;
  kind: Uint8Array;
  node: Uint32Array;
  head = 0;
  count = 0;
  /** The time of the last event pushed: the next may not be earlier. */
  last = -Infinity;

  constructor(capacity: number) {
    this.time = new Float64Array(capacity);
    this.seq = new Float64Array(capacity);
    this.kind = new Uint8Array(capacity);
    this.node = new Uint32Array(capacity);
  }

  push(time: number, seq: number, kind: number, node: number): void {
    if (this.count === this.time.length) this.#grow();
    const at = (this.head + this.count++) & (this.time.length - 1);
    this.time[at] = time;
    this.seq[at] = seq;
    this.kind[at] = kind;
    this.node[at] = node;
    this.last = time;
  }

  /** Move the oldest event into `out`. The lane must not be empty. */
  shiftInto(out: QueuedEvent): void {
    out.time = this.time[this.head];
    out.kind = this.kind[this.head];
    out.node = this.node[this.head];
    this.head = (this.head + 1) & (this.time.length - 1);
    this.count--;
  }

  #grow(): void {
    const old = this.time.length;
    const next = new Lane(2 * old);
    // A loop: the ring's events, oldest first, go to the front of the larger arrays.
    for (let i = 0; i < this.count; i++) {
      const at = (this.head + i) & (old - 1);
      next.time[i] = this.time[at];
      next.seq[i] = this.seq[at];
      next.kind[i] = this.kind[at];
      next.node[i] = this.node[at];
    }
    this.time = next.time;
    this.seq = next.seq;
    this.kind = next.kind;
    this.node = next.node;
    this.head = 0;
  }
}

/** A lane's first capacity; a power of two, as the ring's arithmetic needs. */
const LANE_CAPACITY = 1024;

export class EventQueue {
  #time: Float64Array;
  #seq: Float64Array;
  #kind: Uint8Array;
  #node: Uint32Array;
  #size = 0;
  #nextSeq = 0;
  #lanes: Lane[];

  /** A queue with room for `capacity` events in its heap before it grows, and `lanes` lanes. */
  constructor(capacity = 1024, lanes = 0) {
    this.#time = new Float64Array(capacity);
    this.#seq = new Float64Array(capacity);
    this.#kind = new Uint8Array(capacity);
    this.#node = new Uint32Array(capacity);
    this.#lanes = Array.from({ length: lanes }, () => new Lane(LANE_CAPACITY));
  }

  get size(): number {
    return this.#lanes.reduce((sum, lane) => sum + lane.count, this.#size);
  }

  /** Bytes the queue's arrays hold, for the memory measurement. */
  get bytes(): number {
    const heap = this.#time.byteLength + this.#seq.byteLength + this.#kind.byteLength +
      this.#node.byteLength;
    return this.#lanes.reduce(
      (sum, lane) =>
        sum + lane.time.byteLength + lane.seq.byteLength + lane.kind.byteLength +
        lane.node.byteLength,
      heap,
    );
  }

  push(time: number, kind: number, node: number): void {
    if (this.#size === this.#time.length) this.#grow();
    this.#time[this.#size] = time;
    this.#seq[this.#size] = this.#nextSeq++;
    this.#kind[this.#size] = kind;
    this.#node[this.#size] = node;
    this.#siftUp(this.#size++);
  }

  /**
   * Add an event to a lane. Its time may not be earlier than that of the lane's last event; the
   * event still leaves the queue in its place by time and insertion among all events.
   */
  pushInOrder(lane: number, time: number, kind: number, node: number): void {
    const into = this.#lanes[lane];
    if (time < into.last) {
      throw new Error(`event queue: lane ${lane} takes times in order, and ${time} is early`);
    }
    into.push(time, this.#nextSeq++, kind, node);
  }

  /** The time of the earliest event, or Infinity when the queue is empty. */
  nextTime(): number {
    let earliest = this.#size > 0 ? this.#time[0] : Infinity;
    // A loop over the lanes, as in `popInto`: a windowed loop asks before every event.
    for (let i = 0; i < this.#lanes.length; i++) {
      const lane = this.#lanes[i];
      if (lane.count > 0 && lane.time[lane.head] < earliest) earliest = lane.time[lane.head];
    }
    return earliest;
  }

  /** Move the earliest event into `out`; false when the queue is empty. */
  popInto(out: QueuedEvent): boolean {
    // The earliest of the heap's top and each lane's oldest event, by time and then insertion.
    let from: Lane | undefined;
    let time = this.#size > 0 ? this.#time[0] : Infinity;
    let seq = this.#size > 0 ? this.#seq[0] : Infinity;
    // A loop over the lanes: a handful at most, on the path of every event.
    for (let i = 0; i < this.#lanes.length; i++) {
      const lane = this.#lanes[i];
      if (lane.count === 0) continue;
      const laneTime = lane.time[lane.head];
      const laneSeq = lane.seq[lane.head];
      if (laneTime < time || (laneTime === time && laneSeq < seq)) {
        from = lane;
        time = laneTime;
        seq = laneSeq;
      }
    }
    if (from !== undefined) {
      from.shiftInto(out);
      return true;
    }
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
