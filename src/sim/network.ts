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

/** The mean one-way delay: a lognormal's mean for the median and spread above. */
export const DELAY_MEAN = DELAY_MEDIAN * Math.exp(DELAY_SPREAD * DELAY_SPREAD / 2);

/**
 * The shortest delay a message can have, 5 ms. A lognormal with this median and spread falls
 * below it about twice in a million draws, so the floor changes almost nothing; it is what lets
 * threads that simulate different parts of the system run 5 ms of virtual time apart, since no
 * message sent inside such a window arrives inside it (ADR-0008).
 */
export const DELAY_FLOOR = 5_000;

/** One message's delay. */
export function networkDelay(stream: RandomStream): number {
  return Math.max(DELAY_FLOOR, lognormal(stream, DELAY_MEAN, DELAY_SPREAD));
}

/**
 * One message's delay from two uniform numbers in [0, 1), for a delay that must come out the
 * same wherever it is worked out: the caller draws the two from a hash of what the message is.
 */
export function delayFrom(u1: number, u2: number): number {
  const z = Math.sqrt(-2 * Math.log(1 - u1)) * Math.cos(2 * Math.PI * u2);
  const delay = DELAY_MEAN * Math.exp(DELAY_SPREAD * z - (DELAY_SPREAD * DELAY_SPREAD) / 2);
  return Math.max(DELAY_FLOOR, delay);
}

/** A delay's variance as a share of its squared mean: exp(spread²) - 1 for a lognormal. */
const DELAY_RELATIVE_VARIANCE = Math.exp(DELAY_SPREAD * DELAY_SPREAD) - 1;

/**
 * The total of `count` delays in one draw (ADR-0008): a lognormal with the sum's exact mean and
 * variance. A sum of lognormals is close to lognormal at this spread, so a batch of fetches, whose
 * single delays nothing observes, costs one draw in place of two per fetch.
 */
export function totalDelay(stream: RandomStream, count: number): number {
  const sigma = Math.sqrt(Math.log(1 + DELAY_RELATIVE_VARIANCE / count));
  return Math.max(count * DELAY_FLOOR, lognormal(stream, count * DELAY_MEAN, sigma));
}

/**
 * Payloads for messages in flight: up to four numbers each, in typed arrays, with freed slots
 * reused, so the event queue keeps one integer per event and a message costs no object.
 */
export class MessagePool {
  #a: Float64Array;
  #b: Float64Array;
  #c: Float64Array;
  #d: Float64Array;
  #free: number[] = [];
  #next = 0;

  constructor(capacity = 1024) {
    this.#a = new Float64Array(capacity);
    this.#b = new Float64Array(capacity);
    this.#c = new Float64Array(capacity);
    this.#d = new Float64Array(capacity);
  }

  /** Store a payload; the returned slot goes into the event. */
  put(a: number, b: number, c: number, d = 0): number {
    const slot = this.#free.pop() ?? this.#next++;
    if (slot === this.#a.length) this.#grow();
    this.#a[slot] = a;
    this.#b[slot] = b;
    this.#c[slot] = c;
    this.#d[slot] = d;
    return slot;
  }

  d(slot: number): number {
    return this.#d[slot];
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
    this.#d = grown(this.#d);
  }
}
