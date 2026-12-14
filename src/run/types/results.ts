/** Types for src/run/results.ts. */

/** The machine and runtime a run ran on, as its results record them. */
export interface Platform {
  os: string;
  arch: string;
  deno: string;
}
