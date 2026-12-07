import { deepStrictEqual, strictEqual } from "node:assert/strict";
import {
  crawlTable,
  effortTable,
  runScenario,
  sameCounts,
  scenarios,
} from "../../src/crawl/scenarios.ts";

Deno.test("the scenarios cover both event modes, each churn level, and both fleets", () => {
  const plan = scenarios(1_000_000);
  strictEqual(plan.length, 6);
  deepStrictEqual([...new Set(plan.map((s) => s.eventMode))].sort(), ["batched", "perLink"]);
  deepStrictEqual([...new Set(plan.map((s) => s.churn))].sort(), ["default", "harsh", "none"]);
  deepStrictEqual([...new Set(plan.map((s) => `${s.nodes}/${s.shards}`))], [
    "100/4",
    "100000/1024",
  ]);
});

Deno.test("the scaled fleet keeps 10,000 assets a node, with at least one shard's workers", () => {
  deepStrictEqual(scenarios(10_000_000).slice(0, 1).map((s) => [s.nodes, s.shards]), [[1_000, 40]]);
  deepStrictEqual(scenarios(20_000).slice(0, 1).map((s) => [s.nodes, s.shards]), [[25, 1]]);
});

Deno.test("a scenario passes when its crawl completes with every asset done", () => {
  const [perLink, batched] = scenarios(20_000).slice(0, 2).map(runScenario);
  strictEqual(perLink.pass && batched.pass, true);
  strictEqual(sameCounts(perLink.stats, batched.stats), true);
  const fewer = { ...batched.stats, assetsDone: batched.stats.assetsDone - 1 };
  strictEqual(sameCounts(perLink.stats, fewer), false);
  strictEqual(crawlTable([perLink, batched]).split("\n").length, 4);
  strictEqual(effortTable([perLink, batched]).split("\n").length, 4);
});
