/** Types for src/sim/window.ts. */

/**
 * The shared memory threads use to run windows of virtual time in step: counters for the barrier
 * they meet at, and what each thread publishes at a window's end.
 */
export interface WindowShare {
  /** 32-bit integers: the barrier's epoch and arrivals, and the reason to stop, if any. */
  control: SharedArrayBuffer;
  /** 64-bit floats: the completion time, then each thread's next event time and pending count. */
  times: SharedArrayBuffer;
  threads: number;
}
