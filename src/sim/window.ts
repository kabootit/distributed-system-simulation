/**
 * Windows of virtual time for threads that each simulate a part of the system (ADR-0008). No
 * message takes less than `DELAY_FLOOR` to arrive, so for a window of that length nothing sent
 * inside it arrives inside it: every thread can run the window's events on its own, and the
 * threads need to meet only between windows, to hand over what they sent.
 *
 * `WindowSync` is one thread's side of that meeting, on shared memory: a barrier, and a few
 * numbers each thread publishes before it.
 */
import { DELAY_FLOOR } from "./network.ts";
import type { WindowShare } from "./types/window.ts";

/** A window's length in virtual microseconds. */
export const WINDOW = DELAY_FLOOR;

/** The start of the window that holds a time: windows start at whole multiples of their length. */
export const windowOf = (time: number): number => Math.floor(time / WINDOW) * WINDOW;

/** Where the barrier's counters sit in the control integers. */
const EPOCH = 0;
const ARRIVED = 1;
const STOP = 2;

/**
 * How many times a thread looks again for the others before it sleeps until they wake it. A
 * window's work takes a fraction of a millisecond, and waking a sleeping thread costs about as
 * much, so a thread looks for about that long first: loop threads are few, and each has a core.
 */
const SPINS = 50_000;

/** Shared memory for `threads` threads to run windows in step. */
export function createWindowShare(threads: number): WindowShare {
  const times = new SharedArrayBuffer(8 * (1 + 2 * threads));
  new Float64Array(times)[0] = NaN;
  return { control: new SharedArrayBuffer(4 * 3), times, threads };
}

export class WindowSync {
  #control: Int32Array;
  #times: Float64Array;
  #threads: number;
  #index: number;

  /** Thread `index`'s side of a share. */
  constructor(share: WindowShare, index: number) {
    this.#control = new Int32Array(share.control);
    this.#times = new Float64Array(share.times);
    this.#threads = share.threads;
    this.#index = index;
  }

  /**
   * Wait until every thread has called `meet` once more. The last thread to arrive lets the
   * others go; a thread that waits looks a while for that, then sleeps until woken.
   */
  meet(): void {
    const control = this.#control;
    const epoch = Atomics.load(control, EPOCH);
    if (Atomics.add(control, ARRIVED, 1) === this.#threads - 1) {
      Atomics.store(control, ARRIVED, 0);
      Atomics.add(control, EPOCH, 1);
      Atomics.notify(control, EPOCH);
      return;
    }
    // A loop: look, and after enough looks sleep; a wake-up or a changed epoch ends it.
    let spins = 0;
    while (Atomics.load(control, EPOCH) === epoch) {
      if (++spins > SPINS) Atomics.wait(control, EPOCH, epoch);
    }
  }

  /**
   * Before a meeting: this thread's earliest time still to come (its next event, or the arrival
   * of anything it sent), and how many URLs it has pending.
   */
  publish(next: number, pending: number): void {
    this.#times[1 + this.#index] = next;
    this.#times[1 + this.#threads + this.#index] = pending;
  }

  /** After a meeting: the earliest time any thread published. */
  earliest(): number {
    return this.#times.subarray(1, 1 + this.#threads).reduce((a, b) => Math.min(a, b), Infinity);
  }

  /** After a meeting: the pending URLs of all threads together. */
  pending(): number {
    return this.#times.subarray(1 + this.#threads).reduce((a, b) => a + b, 0);
  }

  /** Record the virtual time the simulated work completed; every thread sees it after a meeting. */
  complete(time: number): void {
    this.#times[0] = time;
  }

  completedAt(): number | undefined {
    return Number.isNaN(this.#times[0]) ? undefined : this.#times[0];
  }

  /** Ask every thread to stop, with a reason code above 0; they see it after a meeting. */
  stop(reason: number): void {
    Atomics.store(this.#control, STOP, reason);
  }

  /** The reason to stop, or 0. */
  stopped(): number {
    return Atomics.load(this.#control, STOP);
  }
}
