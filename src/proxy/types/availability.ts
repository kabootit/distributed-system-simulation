/** Types for src/proxy/availability.ts. */

/** How many of some chunks were unreadable at one instant, for each replication factor at once. */
export interface UnreadableCounts {
  /** The chunks checked. */
  chunks: number;
  /** Index k: the chunks whose first k distinct holders were all offline. Index 0 is `chunks`. */
  atLeast: Float64Array;
}
