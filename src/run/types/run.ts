/** Types for src/run/run.ts. */
import type { RunConfig, RunResults } from "../../model/types/schemas.ts";

/** The three files of a run's folder, as text. */
export interface RunFiles {
  "config.json": string;
  "results.json": string;
  "report.md": string;
}

/** How a run reaches the disk: tests pass a stand-in, tasks pass Deno's own functions. */
export interface RunIo {
  mkdir: (path: string) => Promise<void>;
  write: (path: string, text: string) => Promise<void>;
}

/** A finished run: its results, and the files to write. */
export interface FinishedRun {
  config: RunConfig;
  results: RunResults;
  files: RunFiles;
}
