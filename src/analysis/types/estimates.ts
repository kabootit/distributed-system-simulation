/** Types for src/analysis/estimates.ts. */

/**
 * The inputs every estimate starts from. Fields that are run variables carry the run variable's
 * name (docs/plans/2026-11-30-project-plan.md, "Run variables"), so they map onto the run
 * configuration once its schema exists.
 */
export interface EstimateInputs {
  /** Share of nodes offline at any instant (`offlineFraction`). */
  offlineFraction: number;
  /** N: how many chunks, objects or keys each count covers. */
  itemCount: number;
  /** Nodes in the fleet (`nodeCount`). */
  nodeCount: number;
  /** Total fleet storage in bytes (`fleetStorage`). */
  fleetStorage: number;
  /** Largest corpus size in bytes (`corpusSizeMax`). */
  corpusSizeMax: number;
}

/** How a value renders in the estimates table. */
export type Unit = "count" | "probability" | "bytes" | "ratio";

/** One number the design doc cites. */
export interface Estimate {
  name: string;
  formula: string;
  value: number;
  unit: Unit;
}
