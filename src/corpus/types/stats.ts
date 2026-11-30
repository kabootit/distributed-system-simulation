/** Types for src/corpus/stats.ts. */

/** One statistic against its target. */
export interface StatRow {
  name: string;
  target: string;
  measured: string;
  pass: boolean;
}

/** The exact size figures from streaming every id, with no sampling. */
export interface ExactSizes {
  total: number;
  min: number;
  max: number;
  seconds: number;
}

/** A statistics run: its rows, how much it sampled, and how fast it generated. */
export interface CorpusStats {
  rows: StatRow[];
  sampledAssets: number;
  sampledPages: number;
  seconds: number;
  /** Assets generated per second during the asset sample. */
  assetsPerSecond: number;
}
