/** Types for src/crawl/scenarios.ts. */
import type { CrawlStats, EventMode } from "./crawl.ts";

/** How hard the fleet churns in a scenario. */
export type ChurnLevel = "none" | "default" | "harsh";

/** One crawl the spike runs: a corpus size, a fleet, an event mode and a churn level. */
export interface Scenario {
  name: string;
  assets: number;
  nodes: number;
  shards: number;
  eventMode: EventMode;
  churn: ChurnLevel;
}

/** A scenario's run, and whether it met what every crawl must. */
export interface ScenarioRun {
  scenario: Scenario;
  stats: CrawlStats;
  /**
   * The completion signal came with every reachable asset done, nothing left unfinished, and no
   * done report ahead of its links.
   */
  pass: boolean;
}
