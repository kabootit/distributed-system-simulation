/**
 * The crawls the spike runs (ADR-0005, ADR-0006): the two event modes without churn, to check that
 * batching events changes no count, and the baseline under default and harsh churn, on the full
 * fleet and on a fleet scaled to the target's load of 10^4 assets a node.
 */
import { createCorpus } from "../corpus/assets.ts";
import { DEFAULT_CORPUS } from "../corpus/config.ts";
import { DEFAULT_FLEET, SECOND } from "../sim/fleet.ts";
import type { FleetConfig } from "../sim/types/fleet.ts";
import { DEFAULT_CRAWL, runCrawl } from "./crawl.ts";
import type { CrawlStats } from "./types/crawl.ts";
import type { ChurnLevel, Scenario, ScenarioRun } from "./types/scenarios.ts";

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

/** The spike's scenarios for a corpus of `assets` assets. */
export function scenarios(assets: number): Scenario[] {
  const scaledNodes = Math.max(NODES_PER_SHARD, Math.round(assets / ASSETS_PER_NODE));
  const scaled = { assets, nodes: scaledNodes, shards: Math.round(scaledNodes / NODES_PER_SHARD) };
  const full = { assets, nodes: DEFAULT_FLEET.nodeCount, shards: DEFAULT_CRAWL.shards };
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

/** Run one scenario. */
export function runScenario(scenario: Scenario): ScenarioRun {
  const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: scenario.assets });
  const stats = runCrawl(corpus, fleetFor(scenario), {
    ...DEFAULT_CRAWL,
    shards: scenario.shards,
    eventMode: scenario.eventMode,
    churn: scenario.churn !== "none",
  });
  const pass = stats.completedAt !== undefined && stats.assetsDone === stats.reachable &&
    stats.unfinished === 0 && stats.unackedAtDone === 0;
  return { scenario, stats, pass };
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
