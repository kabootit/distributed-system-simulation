/** Types for src/run/compare.ts. */
import type { RunConfig, RunResults } from "../../model/types/schemas.ts";

/** One run read back from its folder. */
export interface LoadedRun {
  /** The folder's name under `runs/`. */
  folder: string;
  config: RunConfig;
  results: RunResults;
}

/** A run folder read and checked: the run, or what is wrong with it. */
export type LoadResult =
  | { ok: true; run: LoadedRun }
  | { ok: false; problems: string[] };
