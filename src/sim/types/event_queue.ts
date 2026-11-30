/** Types for src/sim/event_queue.ts. */

/** One event taken from the queue: when it happens, what kind it is, and which node it concerns. */
export interface QueuedEvent {
  /** Virtual time in microseconds. */
  time: number;
  kind: number;
  node: number;
}
