/** Types for src/crawl/scenarios.ts. */
import type { CrawlStats, EventMode } from "./crawl.ts";
import type { FetchMode } from "./fetch_work.ts";

/** How hard the fleet churns in a scenario. */
export type ChurnLevel = "none" | "default" | "harsh";

/**
 * The engine that runs a scenario: the one loop (src/crawl/crawl.ts), or the loop split across
 * threads (src/crawl/windowed.ts).
 */
export type Engine = "oneLoop" | "windowed";

/**
 * One crawl the spike runs: a corpus size, a fleet, an event mode, a churn level, a fetch path
 * and an engine.
 */
export interface Scenario {
  name: string;
  assets: number;
  nodes: number;
  shards: number;
  eventMode: EventMode;
  churn: ChurnLevel;
  /** How fetches get their answers: by URL text (the reference) or by ids. */
  work: FetchMode;
  engine: Engine;
  /**
   * For the windowed engine: its loop threads, and the fetch threads they share (0 leaves each
   * loop thread its own fetches). Both 0 for the one loop.
   */
  threads: number;
  fetchThreads: number;
  /** The name of the scenario this one must reproduce, if any. */
  mirrors: string | undefined;
}

/**
 * What a run must reproduce of the run it mirrors. On the same engine, every count. On the other
 * engine, where messages take other delays, what a crawl gets right whatever the timing: without
 * churn the same assets and outcomes, and under churn every asset and a like share of duplicates.
 */
export type MirrorKind = "everyCount" | "sameCrawl";

/** A run that mirrors another, what it had to reproduce of it, and whether it did. */
export interface MirrorCheck {
  run: ScenarioRun;
  mirrored: ScenarioRun;
  must: MirrorKind;
  same: boolean;
}

/** A scenario's run, and whether it met what every crawl must. */
export interface ScenarioRun {
  scenario: Scenario;
  stats: CrawlStats;
  /**
   * The completion signal came with every reachable asset done, nothing left unfinished, no
   * done report ahead of its links, and no URL on which the id path and the text path disagreed.
   */
  pass: boolean;
}
