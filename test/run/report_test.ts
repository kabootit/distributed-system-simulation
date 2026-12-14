import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { runFullScale } from "../../src/crawl/full_scale.ts";
import { defaultConfig } from "../../src/model/schemas.ts";
import { layer, resolve } from "../../src/run/config.ts";
import {
  costTable,
  differencesTable,
  formatMetric,
  metricsTable,
  reportOf,
} from "../../src/run/report.ts";
import { buildResults } from "../../src/run/results.ts";
import type { CrawlLimits } from "../../src/crawl/types/full_scale.ts";
import type { RunConfig } from "../../src/model/types/schemas.ts";
import type { Platform } from "../../src/run/types/results.ts";

const LIMITS: CrawlLimits = { wallSeconds: 600, memoryBytes: 16e9 };
const PLATFORM: Platform = { os: "darwin", arch: "aarch64", deno: "2.9.8" };
const AT = new Date("2026-12-07T21:08:33.456Z");

function small(): RunConfig {
  const parsed = layer("quick", {
    assetCount: 20_000,
    nodeCount: 200,
    frontierShards: 4,
    loopThreads: 2,
    fetchThreads: 0,
  }, []);
  if (!parsed.ok) throw new Error(parsed.problems.join("; "));
  return parsed.config;
}

const config = small();
const run = await runFullScale(resolve(config, "small"), false, LIMITS);
const results = buildResults("small", config, run, LIMITS, AT, PLATFORM);

Deno.test("a metric prints by its unit", () => {
  deepStrictEqual(
    [
      formatMetric(1, "share"),
      formatMetric(0, "share"),
      formatMetric(0.012261, "share"),
      formatMetric(2_370.4, "seconds"),
      formatMetric(14_303_663, "count"),
      formatMetric(85.22e12, "bytes"),
      formatMetric(null, "share"),
    ],
    ["100%", "0%", "1.2261%", "2,370 s", "14,303,663", "85.220 TB", "none"],
  );
});

Deno.test("the configuration section marks what differs from the defaults, and says so when nothing does", () => {
  strictEqual(differencesTable(defaultConfig()), "Every variable is at its default.");
  const table = differencesTable(config).split("\n");
  strictEqual(table.length, 2 + 5);
  strictEqual(table.includes("| `assetCount` | 20000 | 1000000000 |"), true);
  strictEqual(table.includes("| `fetchThreads` | 0 | 5 |"), true);
  strictEqual(table.some((row) => row.includes("offlineFraction")), false, "defaults stay out");
});

Deno.test("the metrics table has a row per metric, with its verdict, technique and validation", () => {
  const rows = metricsTable(results.metrics).split("\n");
  strictEqual(rows.length, 2 + results.metrics.length);
  strictEqual(
    rows[2].startsWith("| Crawl completeness | 100% | every reachable asset: 1 | pass |"),
    true,
  );
  strictEqual(rows.filter((row) => row.includes("| not built |")).length, 4);
  strictEqual(rows.every((row) => row.split(" | ").length === 7), true, "seven columns a row");
  const failing = results.metrics.map((m) =>
    m.id === "crawlCompleteness" ? { ...m, verdict: "fail" as const, value: 0.99 } : m
  );
  strictEqual(metricsTable(failing).split("\n")[2].includes("| 99.0000% |"), true);
  strictEqual(metricsTable(failing).split("\n")[2].includes("| **fail** |"), true);
});

Deno.test("the report has its sections in order, and says pass or fail at the top", () => {
  const report = reportOf(config, results, run, LIMITS);
  deepStrictEqual(
    report.split("\n").filter((line) => line.startsWith("#")),
    [
      "# Run report: small",
      "## Configuration",
      "## Metrics",
      "## Limits",
      "## The crawl",
      "## Cost",
    ],
  );
  strictEqual(report.includes("**Result: pass.**"), true);
  strictEqual(
    report.includes("Started 2026-12-07T21:08:33.456Z on darwin aarch64, Deno 2.9.8."),
    true,
  );
  strictEqual(report.includes(costTable(results)), true);
  strictEqual(report.includes("| Wall time | 600 s |"), true, "the limits table");
  strictEqual(report.includes("| small | 200 | 4 |"), true, "the crawl table, by the run's name");
  strictEqual(/\/Users\/|\/home\//.test(report), false, "no home path in a report");
  const failed = reportOf(config, { ...results, pass: false }, run, LIMITS);
  strictEqual(failed.includes("**Result: fail.**"), true);
});
