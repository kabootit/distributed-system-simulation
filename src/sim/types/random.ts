/** Types for src/sim/random.ts. */

/** A seeded source of uniform numbers in [0, 1). */
export interface RandomStream {
  next(): number;
}

/**
 * The purposes that each draw from their own stream, derived from the run seed, so adding draws
 * for one purpose never shifts another's sequence.
 */
export type StreamName = "churn" | "storage" | "network" | "corruption" | "loss";
