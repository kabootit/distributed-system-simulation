/**
 * A run's results (ADR-0009): each number the run reports, with its goal, the technique that
 * produced it and the validation behind it (docs/rules/verify-derived-values.md), then the
 * crawl's counts and what the run cost. The metrics of task C that no code measures yet appear
 * as not built, so a report always shows the whole list.
 */
import { batchLossChance, ownerlessShare } from "../analysis/estimates.ts";
import { BYTES_SAMPLE, BYTES_TOLERANCE } from "../crawl/full_scale.ts";
import { DEFAULT_CRAWL } from "../crawl/crawl.ts";
import { SECOND } from "../sim/fleet.ts";
import { DELAY_MEAN } from "../sim/network.ts";
import type { CrawlLimits, FullScaleRun } from "../crawl/types/full_scale.ts";
import type { Metric, MetricId, RunConfig, RunResults } from "../model/types/schemas.ts";
import type { Platform } from "./types/results.ts";

/** A node's mean online period in seconds: what makes the long-run offline share come out. */
const meanOnlineSeconds = (config: RunConfig): number =>
  config.offlineDuration * (1 - config.offlineFraction) / config.offlineFraction;

/** A metric no built code measures yet. */
const notBuilt = (id: MetricId, label: string, unit: Metric["unit"], goal: string): Metric => ({
  id,
  label,
  value: null,
  unit,
  goal,
  verdict: "notBuilt",
  technique: "not built yet",
  validation: "none yet",
  estimate: null,
  estimateNote: "",
});

/** The metrics of one run. */
export function metricsOf(config: RunConfig, { run, bytes }: FullScaleRun): Metric[] {
  const s = run.stats;
  const done = s.completedAt !== undefined;
  const online = meanOnlineSeconds(config);
  // A full batch's fetches: two message delays a URL.
  const batchSeconds = config.crawlBatchSize * 2 * DELAY_MEAN / SECOND;
  const shardTime = config.frontierShards * (s.completedAt ?? Infinity);
  const noEstimate = { estimate: null, estimateNote: "" };
  return [
    {
      id: "crawlCompleteness",
      label: "Crawl completeness",
      value: s.assetsDone / s.reachable,
      unit: "share",
      goal: "every reachable asset: 1",
      verdict: s.assetsDone === s.reachable && s.unfinished === 0 ? "pass" : "fail",
      technique: "a crawl of every asset on the windowed engine, links as ids (ADR-0008)",
      validation:
        "the reachable assets from the corpus's id layout; ids against text with every count " +
        "identical at 10^6 assets (`measure:crawl`)",
      ...noEstimate,
    },
    {
      id: "completionSignal",
      label: "Completion signal, in virtual time",
      value: done ? s.completedAt! / SECOND : null,
      unit: "seconds",
      goal: "a signal, with nothing pending or leased and no done report ahead of its links",
      verdict: done && s.unfinished === 0 && s.unackedAtDone === 0 ? "pass" : "fail",
      technique: "every shard's quiet interval covering one instant (ADR-0006)",
      validation:
        `the frontier's own counts at the signal: ${s.unfinished} unfinished, ${s.unackedAtDone} done reports ahead of their links`,
      ...noEstimate,
    },
    {
      id: "duplicateFetches",
      label: "Dedup: fetches beyond one per URL",
      value: s.duplicateFetches / s.fetches,
      unit: "share",
      goal: "none set: the crawl is at-least-once, and a repeat fetch writes nothing new",
      verdict: "reported",
      technique: "fetches, less URLs done, less fetches still in a live worker's hands",
      validation:
        "the one loop against the windowed engine at 10^6 assets under harsh churn: within 30% " +
        "(`measure:crawl`)",
      estimate: batchLossChance(batchSeconds, online),
      estimateNote: "a full batch's duration over a node's mean online period",
    },
    {
      id: "textDisagreements",
      label: "URLs where the id path and the text path disagree",
      value: s.mismatches,
      unit: "count",
      goal: "0",
      verdict: s.mismatches > 0 ? "fail" : s.sampled > 0 ? "pass" : "reported",
      technique: `${config.sliceShare} of URLs, picked by a hash of the key, fetched both ways`,
      validation: `${
        s.sampled.toLocaleString("en-US")
      } URLs compared exactly: outcome, followed keys in order, skip counts`,
      ...noEstimate,
    },
    {
      id: "bytesFetched",
      label: "Bytes fetched",
      value: s.bytesFetched,
      unit: "bytes",
      goal: `within ${BYTES_TOLERANCE} standard errors of the corpus sample`,
      verdict: bytes.apart <= BYTES_TOLERANCE ? "pass" : "fail",
      technique: "virtual bytes: each asset's size, counted once when its fetch completes",
      validation: `${bytes.apart.toFixed(1)} standard errors from the estimate`,
      estimate: bytes.estimate,
      estimateNote: `the mean size of ${
        BYTES_SAMPLE.toLocaleString("en-US")
      } sampled assets, times the reachable assets`,
    },
    {
      id: "ownerlessShardTime",
      label: "Shard time without an owner",
      value: s.shardStall / shardTime,
      unit: "share",
      goal: "none set",
      verdict: "reported",
      technique: "each shard's time between losing its owner and its next owner serving",
      validation: "none beyond the closed form beside it",
      estimate: ownerlessShare(config.shardLease, DEFAULT_CRAWL.replayDelay / SECOND, online),
      estimateNote: "the shard lease plus the rebuild, over a node's mean online period",
    },
    notBuilt("durability", "Durability: objects below k copies", "share", "no permanent loss"),
    notBuilt("recoveryTime", "Recovery time after a node leaves", "seconds", "set by its ADR"),
    notBuilt("readAvailability", "Read availability", "share", "set by its ADR"),
    notBuilt("readTailLatency", "Read tail latency", "seconds", "set by its ADR"),
  ];
}

/** What a run writes as `results.json`. */
export function buildResults(
  name: string,
  config: RunConfig,
  result: FullScaleRun,
  limits: CrawlLimits,
  startedAt: Date,
  platform: Platform,
): RunResults {
  const s = result.run.stats;
  const metrics = metricsOf(config, result);
  return {
    name,
    startedAt: startedAt.toISOString(),
    platform,
    pass: s.stoppedBy === undefined && metrics.every((metric) => metric.verdict !== "fail"),
    metrics,
    crawl: {
      reachable: s.reachable,
      assetsDone: s.assetsDone,
      unfinished: s.unfinished,
      fetches: s.fetches,
      duplicateFetches: s.duplicateFetches,
      storedOther: s.storedOther,
      otherUrls: s.otherUrls,
      deepestAsset: s.deepestAsset,
      batches: s.batches,
      batchesExpired: s.batchesExpired,
      ownerChanges: s.ownerChanges,
      groupRetries: s.groupRetries,
      linksSent: s.linksSent,
      linksReceived: s.linksReceived,
      sampled: s.sampled,
      mismatches: s.mismatches,
      bytesFetched: s.bytesFetched,
      completedAtSeconds: s.completedAt === undefined ? null : s.completedAt / SECOND,
      stoppedBy: s.stoppedBy ?? null,
    },
    limits: { wallSeconds: limits.wallSeconds, memoryBytes: limits.memoryBytes },
    cost: {
      wallSeconds: s.seconds,
      peakRssBytes: s.peakRss,
      events: s.events,
      linksSeenAhead: s.linksSeenAhead,
      fetchThreadWaits: s.resultWaits,
    },
  };
}
