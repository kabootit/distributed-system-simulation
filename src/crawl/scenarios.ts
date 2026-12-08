/**
 * The crawls the spike runs (ADR-0005, ADR-0006): the two event modes without churn, to check that
 * batching events changes no count, and the baseline under default and harsh churn, on the full
 * fleet and on a fleet scaled to the target's load of 10^4 assets a node. Those fetch by URL text
 * in the one loop, the reference. Each batched one then runs again by ids: in the one loop, which
 * must reproduce every count; in the windowed engine on one thread, which must reproduce the
 * crawl; and in the windowed engine on several threads, which must reproduce every count of the
 * windowed engine on one (ADR-0008).
 */
import { createCorpus } from "../corpus/assets.ts";
import { DEFAULT_CORPUS } from "../corpus/config.ts";
import { DEFAULT_FLEET, SECOND } from "../sim/fleet.ts";
import type { FleetConfig } from "../sim/types/fleet.ts";
import { DEFAULT_CRAWL, runCrawl } from "./crawl.ts";
import type { CrawlConfig, CrawlStats } from "./types/crawl.ts";
import type {
  ChurnLevel,
  MirrorCheck,
  MirrorKind,
  Scenario,
  ScenarioRun,
} from "./types/scenarios.ts";
import { runWindowed } from "./windowed.ts";

/** The target's load: assets per node. */
const ASSETS_PER_NODE = 10_000;

/** Workers per shard on the scaled fleet. */
const NODES_PER_SHARD = 25;

/** Harsh churn: a node stays offline 1 minute on average, and so online 9. */
export const HARSH_OFFLINE = 60 * SECOND;

/** The fleet for a churn level; without churn the crawl leaves every node online. */
function fleetFor(scenario: Scenario): FleetConfig {
  const fleet: FleetConfig = { ...DEFAULT_FLEET, nodeCount: scenario.nodes };
  return scenario.churn === "harsh" ? { ...fleet, offlineDuration: HARSH_OFFLINE } : fleet;
}

/**
 * How far the duplicate fetches of a crawl under churn may sit from those of the crawl it mirrors
 * on the other engine: a share of the larger count, or a few fetches where both counts are small.
 */
export const DUPLICATE_BOUND = 0.3;
const DUPLICATE_FLOOR = 20;

/** The reference scenarios for a corpus of `assets` assets: every fetch by URL text, in one loop. */
function references(assets: number): Scenario[] {
  const scaledNodes = Math.max(NODES_PER_SHARD, Math.round(assets / ASSETS_PER_NODE));
  const text = {
    work: "text",
    engine: "oneLoop",
    threads: 0,
    fetchThreads: 0,
    mirrors: undefined,
  } as const;
  const scaled = {
    assets,
    nodes: scaledNodes,
    shards: Math.round(scaledNodes / NODES_PER_SHARD),
    ...text,
  };
  const full = { assets, nodes: DEFAULT_FLEET.nodeCount, shards: DEFAULT_CRAWL.shards, ...text };
  const level = (churn: ChurnLevel): string => `${churn} churn`;
  return [
    {
      name: "scaled fleet, no churn, one event per link",
      ...scaled,
      eventMode: "perLink",
      churn: "none",
    },
    {
      name: "scaled fleet, no churn, batched events",
      ...scaled,
      eventMode: "batched",
      churn: "none",
    },
    {
      name: `scaled fleet, ${level("harsh")}, one event per link`,
      ...scaled,
      eventMode: "perLink",
      churn: "harsh",
    },
    { name: `scaled fleet, ${level("harsh")}`, ...scaled, eventMode: "batched", churn: "harsh" },
    { name: `full fleet, ${level("default")}`, ...full, eventMode: "batched", churn: "default" },
    { name: `full fleet, ${level("harsh")}`, ...full, eventMode: "batched", churn: "harsh" },
  ];
}

/**
 * The spike's scenarios for a corpus of `assets` assets: the references, then each batched
 * reference again by ids, in the one loop and in the windowed engine on one thread. With
 * `threads` above 1, the windowed engine runs once more on that many loop threads, and with
 * `fetchThreads` above 0, once more with that many fetch threads beside them.
 */
export function scenarios(assets: number, threads: number, fetchThreads: number): Scenario[] {
  const text = references(assets);
  const byIds = text.filter((scenario) => scenario.eventMode === "batched").flatMap((
    scenario,
  ): Scenario[] => {
    const oneLoop: Scenario = {
      ...scenario,
      name: `${scenario.name}, by ids`,
      work: "ids",
      mirrors: scenario.name,
    };
    const windowed: Scenario = {
      ...oneLoop,
      name: `${oneLoop.name}, windowed`,
      engine: "windowed",
      threads: 1,
      mirrors: oneLoop.name,
    };
    const onThreads: Scenario = {
      ...windowed,
      name: `${windowed.name} on ${threads} threads`,
      threads,
      mirrors: windowed.name,
    };
    const withFetchThreads: Scenario = {
      ...onThreads,
      name: `${onThreads.name} and ${fetchThreads} fetch threads`,
      fetchThreads,
    };
    return [
      oneLoop,
      windowed,
      ...(threads > 1 ? [onThreads] : []),
      ...(fetchThreads > 0 ? [withFetchThreads] : []),
    ];
  });
  return [...text, ...byIds];
}

/** Run one scenario, with any further crawl settings in `overrides`. */
export async function runScenario(
  scenario: Scenario,
  overrides: Partial<CrawlConfig> = {},
): Promise<ScenarioRun> {
  const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: scenario.assets });
  const config: CrawlConfig = {
    ...DEFAULT_CRAWL,
    shards: scenario.shards,
    eventMode: scenario.eventMode,
    work: scenario.work,
    churn: scenario.churn !== "none",
    ...overrides,
  };
  const fleet = fleetFor(scenario);
  const stats = scenario.engine === "windowed"
    ? await runWindowed(corpus, fleet, config, scenario.threads, scenario.fetchThreads)
    : runCrawl(corpus, fleet, config);
  const pass = stats.completedAt !== undefined && stats.stoppedBy === undefined &&
    stats.assetsDone === stats.reachable && stats.unfinished === 0 &&
    stats.unackedAtDone === 0 && stats.mismatches === 0;
  return { scenario, stats, pass };
}

/**
 * Run scenarios one after another, so each has the machine to itself, inside `wallSeconds` of
 * wall time for all of them. A crawl gets what is left as its own wall limit and stops there;
 * with nothing left, the scenarios still to come do not start.
 */
export function runScenarios(plan: Scenario[], wallSeconds = Infinity): Promise<ScenarioRun[]> {
  const started = performance.now();
  return plan.reduce(
    async (done: Promise<ScenarioRun[]>, scenario): Promise<ScenarioRun[]> => {
      const runs = await done;
      const left = wallSeconds - (performance.now() - started) / 1000;
      return left <= 0 ? runs : [...runs, await runScenario(scenario, { wallLimit: left })];
    },
    Promise.resolve([]),
  );
}

/**
 * Whether two crawls agree on everything a crawl observes. What stays out is what the machine
 * decides, not the crawl: time, memory, waits for a thread, and how many URLs were checked
 * against the text path. With `layouts`, the two ran the windowed engine on different threads,
 * and the simulation's own events stay out too: a batch's links travel as one record to each
 * thread, so the threads decide how many events carry them.
 */
export function sameStats(a: CrawlStats, b: CrawlStats, layouts = false): boolean {
  const observed = (s: CrawlStats): string =>
    JSON.stringify({
      ...s,
      events: layouts ? 0 : s.events,
      seconds: 0,
      memoryBytes: 0,
      peakRss: 0,
      resultWaits: 0,
      linksSeenAhead: 0,
      loopSeconds: {},
      sampled: 0,
      mismatches: 0,
    });
  return observed(a) === observed(b);
}

/** The share of a crawl's fetches that fetched a URL again. */
const duplicateShare = (s: CrawlStats): number => s.duplicateFetches / s.fetches;

/**
 * Whether two crawls of one corpus on different engines are the same crawl. Without churn they
 * agree on every count that does not depend on timing (`sameCounts`). Under churn both reach
 * every asset, and their duplicates sit within `DUPLICATE_BOUND` of the larger count, or within
 * `DUPLICATE_FLOOR` fetches where churn cost too few to compare.
 */
export function sameCrawl(a: ScenarioRun, b: ScenarioRun): boolean {
  if (!a.pass || !b.pass) return false;
  if (a.scenario.churn === "none") return sameCounts(a.stats, b.stats);
  const [fewer, more] = [a.stats.duplicateFetches, b.stats.duplicateFetches].sort((x, y) => x - y);
  return more - fewer <= Math.max(DUPLICATE_BOUND * more, DUPLICATE_FLOOR);
}

/** The runs that mirror another run, each with what it had to reproduce and whether it did. */
export function mirrorChecks(runs: ScenarioRun[]): MirrorCheck[] {
  return runs.flatMap((run): MirrorCheck[] => {
    const mirrored = runs.find((other) => other.scenario.name === run.scenario.mirrors);
    if (mirrored === undefined) return [];
    const must: MirrorKind = mirrored.scenario.engine === run.scenario.engine
      ? "everyCount"
      : "sameCrawl";
    const layouts = run.scenario.engine === "windowed";
    const same = must === "everyCount"
      ? sameStats(run.stats, mirrored.stats, layouts)
      : sameCrawl(run, mirrored);
    return [{ run, mirrored, must, same }];
  });
}

/** What a mirror check found, in words. */
function finding({ run, mirrored, must, same }: MirrorCheck): string {
  const percent = (s: CrawlStats): string => `${(100 * duplicateShare(s)).toFixed(3)}%`;
  if (must === "everyCount") return same ? "every count identical" : "**counts differ**";
  if (run.scenario.churn === "none") {
    return same ? "the same assets and outcomes" : "**counts differ**";
  }
  const duplicates = `duplicates ${percent(run.stats)} against ${percent(mirrored.stats)}`;
  return same ? `every asset; ${duplicates}` : `**differs**: ${duplicates}`;
}

/** The mirror checks as a markdown table: what each run reproduced, and its text checks. */
export function mirrorTable(checks: MirrorCheck[]): string {
  return [
    "| Scenario | Must reproduce | Found | URLs also fetched by text | Disagreements | Waits for a fetch thread | Wall time |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...checks.map((check) => {
      const { scenario, stats: s } = check.run;
      return `| ${scenario.name} | ${scenario.mirrors} | ${finding(check)} | ${n(s.sampled)} | ${
        n(s.mismatches)
      } | ${n(s.resultWaits)} | ${s.seconds.toFixed(1)} s |`;
    }),
  ].join("\n");
}

/**
 * Whether two crawls of one corpus agree on every count that does not depend on timing: the
 * assets done, the duplicates, and what the fetches of other URLs came to. Trap pages are left
 * out: how many fall inside the depth limit depends on which link reaches a page first.
 */
export function sameCounts(a: CrawlStats, b: CrawlStats): boolean {
  const counts = (s: CrawlStats): number[] => [
    s.assetsDone,
    s.duplicateFetches,
    s.outcomes.stored - s.storedOther,
    s.outcomes.redirect,
    s.outcomes.notFound,
    s.outcomes.serverError,
    s.outcomes.emptyPage,
  ];
  return counts(a).every((count, i) => count === counts(b)[i]);
}

const n = (value: number): string => Math.round(value).toLocaleString("en-US");

/** The runs as a markdown table of what each crawl must get right, and what churn cost it. */
export function crawlTable(runs: ScenarioRun[]): string {
  return [
    "| Scenario | Nodes | Shards | Assets done, of reachable | Fetches | Duplicate fetches | Batches expired | Owner changes | Shard time without an owner | Group retries | Deepest asset | Trap pages | Virtual time | Result |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...runs.map(({ scenario, stats: s, pass }) => {
      const shardTime = scenario.shards * (s.completedAt ?? 1);
      return `| ${scenario.name} | ${n(scenario.nodes)} | ${n(scenario.shards)} | ${
        n(s.assetsDone)
      } of ${n(s.reachable)} | ${n(s.fetches)} | ${n(s.duplicateFetches)} (${
        (100 * s.duplicateFetches / s.fetches).toFixed(3)
      }%) | ${n(s.batchesExpired)} | ${n(s.ownerChanges)} | ${
        (100 * s.shardStall / shardTime).toFixed(3)
      }% | ${n(s.groupRetries)} | ${s.deepestAsset} | ${n(s.storedOther)} | ${
        s.completedAt === undefined ? "no signal" : `${n(s.completedAt / SECOND)} s`
      } | ${pass ? "pass" : "**fail**"} |`;
    }),
  ].join("\n");
}

/** The runs as a markdown table of what each crawl cost the simulation. */
export function effortTable(runs: ScenarioRun[]): string {
  return [
    "| Scenario | Events | Events per fetch | Messages per fetch | Links sent | Links received | Batches | URLs per batch | Peak pending, share of URLs | Memory at the end | Wall time | Assets per second |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...runs.map(({ scenario, stats: s }) =>
      `| ${scenario.name} | ${n(s.events)} | ${(s.events / s.fetches).toFixed(2)} | ${
        (s.messages / s.fetches).toFixed(1)
      } | ${n(s.linksSent)} | ${n(s.linksReceived)} | ${n(s.batches)} | ${
        (s.fetches / s.batches).toFixed(1)
      } | ${(100 * s.pendingPeak / (s.reachable + s.otherUrls)).toFixed(0)}% | ${
        n(s.memoryBytes / 1e6)
      } MB | ${s.seconds.toFixed(1)} s | ${n(s.assetsDone / s.seconds)} |`
    ),
  ].join("\n");
}
