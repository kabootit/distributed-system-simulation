import { deepStrictEqual, strictEqual } from "node:assert/strict";
import {
  crawlTable,
  effortTable,
  mirrorChecks,
  mirrorTable,
  runScenarios,
  sameCounts,
  sameCrawl,
  sameStats,
  scenarios,
} from "../../src/crawl/scenarios.ts";
import type { ScenarioRun } from "../../src/crawl/types/scenarios.ts";

Deno.test("the reference scenarios cover both event modes, each churn level, and both fleets", () => {
  const plan = scenarios(1_000_000, 1, 0).filter((s) => s.work === "text");
  strictEqual(plan.length, 6);
  deepStrictEqual([...new Set(plan.map((s) => s.eventMode))].sort(), ["batched", "perLink"]);
  deepStrictEqual([...new Set(plan.map((s) => s.churn))].sort(), ["default", "harsh", "none"]);
  deepStrictEqual([...new Set(plan.map((s) => `${s.nodes}/${s.shards}`))], [
    "100/4",
    "100000/1024",
  ]);
  strictEqual(plan.every((s) => s.engine === "oneLoop" && s.mirrors === undefined), true);
});

Deno.test("each batched scenario runs again by ids: in the one loop, then windowed on one thread, on loop threads, and with fetch threads", () => {
  const plan = scenarios(1_000_000, 3, 5);
  const byIds = plan.filter((s) => s.work === "ids");
  strictEqual(plan.length, 22);
  deepStrictEqual(byIds.map((s) => [s.engine, s.threads, s.fetchThreads]), [
    ...Array.from(
      { length: 4 },
      () => [["oneLoop", 0, 0], ["windowed", 1, 0], ["windowed", 3, 0], ["windowed", 3, 5]],
    ).flat(),
  ]);
  strictEqual(byIds.every((s) => s.eventMode === "batched"), true);
  const names = new Set(plan.map((s) => s.name));
  strictEqual(names.size, plan.length, "every scenario has its own name");
  strictEqual(byIds.every((s) => s.mirrors !== undefined && names.has(s.mirrors)), true);
  const windowed = byIds.filter((s) => s.threads > 1);
  strictEqual(
    windowed.every((s) => s.mirrors!.endsWith("by ids, windowed")),
    true,
    "threads mirror the windowed engine on one thread",
  );
  strictEqual(scenarios(1_000_000, 1, 0).length, 14, "without threads, one windowed run each");
  strictEqual(scenarios(1_000_000, 2, 0).length, 18, "without fetch threads, loop threads only");
});

Deno.test("the scaled fleet keeps 10,000 assets a node, with at least one shard's workers", () => {
  const first = (assets: number): number[][] =>
    scenarios(assets, 1, 0).slice(0, 1).map((s) => [s.nodes, s.shards]);
  deepStrictEqual(first(10_000_000), [[1_000, 40]]);
  deepStrictEqual(first(20_000), [[25, 1]]);
});

Deno.test("a scenario passes when its crawl completes with every asset done", async () => {
  const [perLink, batched] = await runScenarios(scenarios(20_000, 1, 0).slice(0, 2));
  strictEqual(perLink.pass && batched.pass, true);
  strictEqual(sameCounts(perLink.stats, batched.stats), true);
  const fewer = { ...batched.stats, assetsDone: batched.stats.assetsDone - 1 };
  strictEqual(sameCounts(perLink.stats, fewer), false);
  strictEqual(crawlTable([perLink, batched]).split("\n").length, 4);
  strictEqual(effortTable([perLink, batched]).split("\n").length, 4);
});

Deno.test("scenarios share one wall limit: a crawl past it stops, and those after it do not start", async () => {
  const plan = scenarios(20_000, 1, 0).slice(0, 3);
  const none = await runScenarios(plan, 0);
  strictEqual(none.length, 0, "with no time, nothing starts");
  const [first, ...rest] = await runScenarios(plan, 0.05);
  strictEqual(first.stats.stoppedBy, "wallLimit");
  strictEqual(first.pass, false);
  strictEqual(rest.length, 0, "the limit went to the first crawl");
});

Deno.test("without churn the id path reproduces every count of the text path, and the windowed engine the crawl of the one loop", async () => {
  const plan = scenarios(20_000, 1, 0).filter((s) =>
    s.name.startsWith("scaled fleet, no churn, batched events")
  );
  const runs = await runScenarios(plan);
  const checks = mirrorChecks(runs);
  deepStrictEqual(
    runs.map((run) => [run.scenario.work, run.scenario.engine, run.pass]),
    [["text", "oneLoop", true], ["ids", "oneLoop", true], ["ids", "windowed", true]],
  );
  deepStrictEqual(checks.map((check) => [check.must, check.same]), [
    ["everyCount", true],
    ["sameCrawl", true],
  ]);
  strictEqual(checks[1].mirrored, runs[1], "the windowed run stands beside the one loop by ids");
  const table = mirrorTable(checks).split("\n");
  strictEqual(table.length, 4);
  strictEqual(table[2].includes("every count identical"), true);
  strictEqual(table[3].includes("the same assets and outcomes"), true);
});

Deno.test("under harsh churn the windowed engine's threads reproduce every count of its one thread", async () => {
  const plan = scenarios(20_000, 2, 2).filter((s) =>
    s.name.startsWith("scaled fleet, harsh churn, by ids")
  );
  const runs = await runScenarios(plan);
  const checks = mirrorChecks(runs);
  deepStrictEqual(runs.map((run) => [run.scenario.threads, run.scenario.fetchThreads, run.pass]), [
    [0, 0, true],
    [1, 0, true],
    [2, 0, true],
    [2, 2, true],
  ]);
  // The one loop by ids mirrors the text run, which is not among these.
  deepStrictEqual(checks.map((check) => check.must), ["sameCrawl", "everyCount", "everyCount"]);
  deepStrictEqual(checks.slice(1).map((check) => check.same), [true, true]);
  strictEqual(runs[1].stats.duplicateFetches > 0, true, "the churn costs duplicates");
  strictEqual(runs.every((run) => run.stats.sampled > 0), true, "text checks ran");
  const counted = { ...runs[2], stats: { ...runs[2].stats, linksNew: runs[2].stats.linksNew + 1 } };
  const [broken] = mirrorChecks([runs[1], counted]);
  strictEqual(broken.same, false, "one count off shows");
  strictEqual(mirrorTable([broken]).includes("**counts differ**"), true);
});

Deno.test("across engines, crawls under churn are the same when both finish with a like number of duplicates", async () => {
  const [run] = await runScenarios(
    scenarios(20_000, 1, 0).filter((s) => s.name === "scaled fleet, harsh churn, by ids"),
  );
  const withDuplicates = (count: number, pass = true): ScenarioRun => ({
    ...run,
    stats: { ...run.stats, duplicateFetches: count },
    pass,
  });
  strictEqual(sameCrawl(withDuplicates(1_000), withDuplicates(1_250)), true, "within 30%");
  strictEqual(sameCrawl(withDuplicates(1_250), withDuplicates(1_000)), true, "either way round");
  strictEqual(sameCrawl(withDuplicates(1_000), withDuplicates(1_500)), false, "past 30%");
  strictEqual(sameCrawl(withDuplicates(0), withDuplicates(15)), true, "too few to compare");
  strictEqual(sameCrawl(withDuplicates(0), withDuplicates(25)), false);
  strictEqual(sameCrawl(withDuplicates(0), withDuplicates(0)), true);
  strictEqual(sameCrawl(withDuplicates(1_000), withDuplicates(1_000, false)), false, "one failed");
});

Deno.test("two crawls are the same only when every count agrees", async () => {
  const [run] = await runScenarios(scenarios(20_000, 1, 0).slice(1, 2));
  const slower = { ...run.stats, seconds: 99, memoryBytes: 1, peakRss: 2, resultWaits: 3 };
  strictEqual(sameStats(run.stats, slower), true, "time, memory and waits are the machine's");
  strictEqual(sameStats(run.stats, { ...run.stats, linksNew: run.stats.linksNew + 1 }), false);
  const skips = { ...run.stats.skips, query: run.stats.skips.query + 1 };
  strictEqual(sameStats(run.stats, { ...run.stats, skips }), false);
  const busier = { ...run.stats, events: run.stats.events + 1 };
  strictEqual(sameStats(run.stats, busier), false, "one engine's events are the crawl's");
  strictEqual(sameStats(run.stats, busier, true), true, "across thread layouts they are not");
});
