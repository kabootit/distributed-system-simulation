/** Types for src/crawl/full_scale.ts. */
import type { CorpusConfig } from "../../corpus/types/config.ts";
import type { FleetConfig } from "../../sim/types/fleet.ts";
import type { CrawlConfig } from "./crawl.ts";
import type { ScenarioRun } from "./scenarios.ts";

/** Everything one crawl on the windowed engine runs with. */
export interface CrawlSetup {
  /** What the crawl's tables call the run. */
  name: string;
  corpus: CorpusConfig;
  fleet: FleetConfig;
  crawl: CrawlConfig;
  /** Loop threads, and the fetch threads they share. */
  threads: number;
  fetchThreads: number;
}

/** The limits a crawl must stay inside (ADR-0008). */
export interface CrawlLimits {
  /** Wall time, in seconds. */
  wallSeconds: number;
  /** Resident memory, in bytes. */
  memoryBytes: number;
}

/** What a crawl of some size should take, from the rates the last recorded runs measured. */
export interface CrawlEstimate {
  seconds: number;
  bytes: number;
}

/**
 * The bytes a crawl fetched beside an estimate that does not come from the crawl: the mean size
 * of assets sampled from the corpus, times the reachable assets.
 */
export interface BytesCheck {
  fetched: number;
  estimate: number;
  /** The estimate's standard error. */
  standardError: number;
  /** How many standard errors the two are apart. */
  apart: number;
}

/** One crawl at full scale, with everything it must get right. */
export interface FullScaleRun {
  run: ScenarioRun;
  bytes: BytesCheck;
  /**
   * The crawl completed with every reachable asset done, inside both limits, with no URL on which
   * the id path and the text path disagreed, and with its bytes near the corpus sample's estimate.
   */
  pass: boolean;
}
