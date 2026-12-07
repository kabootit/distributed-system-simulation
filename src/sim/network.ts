/**
 * The network model (ADR-0002): a message arrives after a lognormal delay, median 50 ms, and
 * reaches its receiver only if the receiver is online then. Delivery and loss are the protocol's
 * to handle; this module gives the delay and a pool for what messages carry.
 */
import { lognormal } from "./random.ts";
import type { RandomStream } from "./types/random.ts";

/** The median one-way delay, in virtual microseconds. */
export const DELAY_MEDIAN = 50_000;

/** The lognormal spread of delays. */
export const DELAY_SPREAD = 0.5;

/** A lognormal's mean for a given median and spread. */
const DELAY_MEAN = DELAY_MEDIAN * Math.exp(DELAY_SPREAD * DELAY_SPREAD / 2);

/** One message's delay. */
export function networkDelay(stream: RandomStream): number {
  return lognormal(stream, DELAY_MEAN, DELAY_SPREAD);
}

/**
 * Payloads for messages in flight: three numbers each, in typed arrays, with freed slots reused,
 * so the event queue keeps one integer per event and a message costs no object.
 */
export class MessagePool {
  #a: Float64Array;
  #b: Float64Array;
  #c: Float64Array;
  #free: number[] = [];
  #next = 0;

  constructor(capacity = 1024) {
    this.#a = new Float64Array(capacity);
    this.#b = new Float64Array(capacity);
    this.#c = new Float64Array(capacity);
  }

  /** Store a payload; the returned slot goes into the event. */
  put(a: number, b: number, c: number): number {
    const slot = this.#free.pop() ?? this.#next++;
    if (slot === this.#a.length) this.#grow();
    this.#a[slot] = a;
    this.#b[slot] = b;
    this.#c[slot] = c;
    return slot;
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

  /** Give a delivered message's slot back. */
  release(slot: number): void {
    this.#free.push(slot);
  }

  /** Slots in use: messages in flight. */
  get inFlight(): number {
    return this.#next - this.#free.length;
  }

  #grow(): void {
    const grown = (old: Float64Array): Float64Array => {
      const next = new Float64Array(old.length * 2);
      next.set(old);
      return next;
    };
    this.#a = grown(this.#a);
    this.#b = grown(this.#b);
    this.#c = grown(this.#c);
  }
}
