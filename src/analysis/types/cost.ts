/** Types for src/analysis/cost.ts. */

/**
 * What the cost model starts from: rates measured on this machine, sizes from the configured
 * defaults, and assumptions about a design not yet built. Times are seconds; sizes are bytes.
 */
export interface CostInputs {
  eventsPerSecond: number;
  chunkChecksPerSecond: number;
  episodesPerSecond: number;
  assets: number;
  pages: number;
  linksPerPage: number;
  nodes: number;
  /** Empty returns per node per day, from `returnEmptyShare` and the churn cycle. */
  emptyReturnsPerNodeDay: number;
  /** Online-offline transitions per node per day. */
  transitionsPerNodeDay: number;
  chunksPerAsset: number;
  replicas: number;
  days: number;
  snapshotsPerDay: number;
  sampledChunks: number;
  episodes: number;
  eventsPerFetch: number;
  eventsPerRepair: number;
  eventsPerRead: number;
  reads: number;
  crawlBytesPerAsset: number;
  bytesPerRepair: number;
  budgetSeconds: number;
  budgetBytes: number;
}

/** Where an input comes from: a measurement here, a configured default, or an assumption. */
export type InputSource = "measured" | "configured" | "assumed";

/** How the inputs table describes one input. */
export interface InputNote {
  description: string;
  source: InputSource;
  /** The ADR or task behind the value. */
  reference: string;
}

/** Some work: how many units, at what rate, holding how much memory. */
export interface Work {
  /** What one unit is, for the table: "events", "chunk checks", "episodes". */
  unit: string;
  units: number;
  perSecond: number;
  bytes: number;
}

/** A proxy's work, with the technique it uses. */
export interface ProxyWork extends Work {
  technique: string;
}

/** One task C measurement: its full-fidelity work at full scale, its proxy, its validation. */
export interface CostRow {
  measurement: string;
  full: Work;
  proxy: ProxyWork | undefined;
  validation: string;
}

/** What `auto` fidelity picks for a measurement. */
export type Choice = "full fidelity" | "proxy" | "over budget";

/** One measurement's choice, and the time the run has spent once it is done. */
export interface CostChoice {
  row: CostRow;
  choice: Choice;
  seconds: number;
  bytes: number;
  cumulativeSeconds: number;
}
