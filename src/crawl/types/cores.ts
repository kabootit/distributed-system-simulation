/** Types for src/crawl/cores.ts. */
import type { LinkWork } from "./link_work.ts";

/** The link work over one set of pages, split across a number of worker threads. */
export interface CoreRun {
  cores: number;
  /** The counts, summed over the workers. */
  work: LinkWork;
  /** Wall time of the timed part, in seconds. */
  seconds: number;
}
