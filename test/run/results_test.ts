import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { runFullScale } from "../../src/crawl/full_scale.ts";
import { METRIC_IDS, resultsSchema } from "../../src/model/schemas.ts";
import { layer, resolve } from "../../src/run/config.ts";
import { buildResults, metricsOf } from "../../src/run/results.ts";
import type { CrawlLimits, FullScaleRun } from "../../src/crawl/types/full_scale.ts";
import type { Platform } from "../../src/run/types/results.ts";
import type { RunConfig } from "../../src/model/types/schemas.ts";

const LIMITS: CrawlLimits = { wallSeconds: 600, memoryBytes: 16e9 };
const PLATFORM: Platform = { os: "darwin", arch: "aarch64", deno: "2.9.8" };
const AT = new Date("2026-12-07T21:08:33.456Z");

/** A small crawl under harsh churn: 50,000 assets, 40 nodes, 4 shards. */
function harsh(): RunConfig {
  const parsed = layer("harsh-churn", {
    assetCount: 50_000,
    nodeCount: 40,
    frontierShards: 4,
    loopThreads: 2,
    fetchThreads: 0,
  }, []);
  if (!parsed.ok) throw new Error(parsed.problems.join("; "));
  return parsed.config;
}

const config = harsh();
const run: FullScaleRun = await runFullScale(resolve(config, "harsh"), false, LIMITS);

Deno.test("a run reports every metric of the list, each with a technique and a validation", () => {
  const metrics = metricsOf(config, run);
  deepStrictEqual(metrics.map((metric) => metric.id), [...METRIC_IDS]);
  strictEqual(
    metrics.every((m) => m.technique.length > 0 && m.validation.length > 0 && m.goal.length > 0),
    true,
  );
  deepStrictEqual(
    metrics.filter((m) => m.verdict === "notBuilt").map((m) => m.id),
    ["durability", "recoveryTime", "readAvailability", "readTailLatency"],
  );
  strictEqual(metrics.filter((m) => m.verdict === "notBuilt").every((m) => m.value === null), true);
});

Deno.test("the crawl's metrics carry its counts, and pass on a complete crawl", () => {
  const s = run.run.stats;
  const byId = Object.fromEntries(metricsOf(config, run).map((m) => [m.id, m]));
  deepStrictEqual(
    [byId.crawlCompleteness.value, byId.crawlCompleteness.verdict],
    [1, "pass"],
  );
  deepStrictEqual(
    [byId.completionSignal.value, byId.completionSignal.verdict],
    [s.completedAt! / 1e6, "pass"],
  );
  strictEqual(byId.duplicateFetches.value, s.duplicateFetches / s.fetches);
  strictEqual(byId.duplicateFetches.value! > 0, true, "harsh churn costs duplicates");
  deepStrictEqual(
    [byId.duplicateFetches.verdict, byId.ownerlessShardTime.verdict],
    ["reported", "reported"],
  );
  deepStrictEqual([byId.textDisagreements.value, byId.textDisagreements.verdict], [0, "pass"]);
  strictEqual(byId.bytesFetched.value, s.bytesFetched);
  strictEqual(byId.bytesFetched.estimate, run.bytes.estimate);
});

Deno.test("the closed forms beside the churn metrics come from the configuration", () => {
  const byId = Object.fromEntries(metricsOf(config, run).map((m) => [m.id, m]));
  // Nodes offline 60 s on average and 10% of the time are online 540 s on average. A full batch
  // of 64 URLs takes 2 delays a URL at 56.66 ms: 7.25 s. The lease and rebuild take 30 s + 10 s.
  const online = 540;
  strictEqual(Math.abs(byId.duplicateFetches.estimate! - 7.2522 / online) < 1e-5, true);
  strictEqual(byId.ownerlessShardTime.estimate, 40 / online);
  strictEqual(byId.crawlCompleteness.estimate, null);
});

Deno.test("a crawl that misses an asset, disagrees on a URL, or gets no signal fails its metric", () => {
  const stats = run.run.stats;
  const verdicts = (changed: Partial<typeof stats>): Record<string, string> =>
    Object.fromEntries(
      metricsOf(config, { ...run, run: { ...run.run, stats: { ...stats, ...changed } } })
        .map((m) => [m.id, m.verdict]),
    );
  strictEqual(verdicts({ assetsDone: stats.assetsDone - 1 }).crawlCompleteness, "fail");
  strictEqual(verdicts({ unfinished: 1 }).crawlCompleteness, "fail");
  strictEqual(verdicts({ completedAt: undefined }).completionSignal, "fail");
  strictEqual(verdicts({ unackedAtDone: 1 }).completionSignal, "fail");
  strictEqual(verdicts({ mismatches: 1 }).textDisagreements, "fail");
  strictEqual(verdicts({ sampled: 0 }).textDisagreements, "reported", "nothing sampled, no pass");
  const far = metricsOf(config, { ...run, bytes: { ...run.bytes, apart: 6 } });
  strictEqual(far.find((m) => m.id === "bytesFetched")!.verdict, "fail");
});

Deno.test("results hold the metrics, the counts, the limits and the cost, and pass only when no metric fails", () => {
  const results = buildResults("harsh", config, run, LIMITS, AT, PLATFORM);
  strictEqual(resultsSchema.safeParse(results).success, true);
  deepStrictEqual(
    [results.name, results.startedAt, results.platform, results.pass],
    ["harsh", "2026-12-07T21:08:33.456Z", PLATFORM, true],
  );
  const s = run.run.stats;
  deepStrictEqual(
    [results.crawl.assetsDone, results.crawl.fetches, results.crawl.stoppedBy],
    [s.assetsDone, s.fetches, null],
  );
  deepStrictEqual(results.limits, LIMITS);
  deepStrictEqual(
    [results.cost.wallSeconds, results.cost.peakRssBytes, results.cost.events],
    [s.seconds, s.peakRss, s.events],
  );
  const missed = { ...run, run: { ...run.run, stats: { ...s, assetsDone: s.assetsDone - 1 } } };
  strictEqual(buildResults("harsh", config, missed, LIMITS, AT, PLATFORM).pass, false);
  const stopped = {
    ...run,
    run: { ...run.run, stats: { ...s, stoppedBy: "memoryLimit" as const } },
  };
  const out = buildResults("harsh", config, stopped, LIMITS, AT, PLATFORM);
  deepStrictEqual([out.pass, out.crawl.stoppedBy], [false, "memoryLimit"]);
});
