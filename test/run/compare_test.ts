import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { layer } from "../../src/run/config.ts";
import {
  change,
  compareReport,
  differingVariables,
  loadRun,
  RUN_FOLDER,
} from "../../src/run/compare.ts";
import { runOnce } from "../../src/run/run.ts";
import type { LoadedRun } from "../../src/run/types/compare.ts";
import type { Platform } from "../../src/run/types/results.ts";
import type { FinishedRun } from "../../src/run/types/run.ts";

const PLATFORM: Platform = { os: "darwin", arch: "aarch64", deno: "2.9.8" };
const AT = new Date("2026-12-07T21:08:33.456Z");

/** A small run: 20,000 assets, 200 nodes, 4 shards, with any overrides. */
function small(name: string, sets: string[]): Promise<FinishedRun> {
  const parsed = layer("quick", {
    assetCount: 20_000,
    nodeCount: 200,
    frontierShards: 4,
    loopThreads: 2,
    fetchThreads: 0,
  }, sets);
  if (!parsed.ok) throw new Error(parsed.problems.join("; "));
  return runOnce(name, parsed.config, AT, PLATFORM);
}

/** A finished run read back from its files, as compare reads it from a folder. */
function load(folder: string, run: FinishedRun): LoadedRun {
  const loaded = loadRun(folder, run.files["config.json"], run.files["results.json"]);
  if (!loaded.ok) throw new Error(loaded.problems.join("; "));
  return loaded.run;
}

const calm = await small("calm", []);
const harsh = await small("harsh", ["offlineDuration=60", "crawlBatchSize=32"]);
const runs = [load("20261207-210833-calm", calm), load("20261207-210900-harsh", harsh)];

Deno.test("a run comes back from its files as it went out", () => {
  deepStrictEqual(runs[0].config, calm.config);
  deepStrictEqual(runs[0].results, calm.results);
  strictEqual(runs[0].folder, "20261207-210833-calm");
});

Deno.test("a folder that is no run is refused, with what is wrong", () => {
  const { files } = calm;
  const problems = (folder: string, config: string, results: string): string[] => {
    const loaded = loadRun(folder, config, results);
    return loaded.ok ? [] : loaded.problems;
  };
  const folder = "20261207-210833-calm";
  deepStrictEqual(problems("../etc", files["config.json"], files["results.json"]), [
    "../etc: not a run folder's name",
  ]);
  ["calm", "runs/20261207-210833-calm", "20261207-210833-", "2026-12-07-calm"].forEach((name) =>
    strictEqual(RUN_FOLDER.test(name), false, name)
  );
  strictEqual(problems(folder, "not json", files["results.json"]).length, 1);
  strictEqual(
    problems(folder, files["config.json"], "{}").every((p) =>
      p.startsWith(`${folder}/results.json`)
    ),
    true,
  );
  const extra = JSON.stringify({ ...calm.config, chunkSize: 4_096 });
  deepStrictEqual(problems(folder, extra, files["results.json"]), [
    `${folder}/config.json: chunkSize: not built yet; it arrives with the ADR that decides it`,
  ]);
  strictEqual(problems(folder, "[]", "[]").length, 2, "both files' problems at once");
});

Deno.test("the variables that differ are those on which the runs do not all agree", () => {
  deepStrictEqual(differingVariables(runs), [
    ["offlineDuration", ["14400", "60"]],
    ["crawlBatchSize", ["64", "32"]],
  ]);
  deepStrictEqual(differingVariables([runs[0], runs[0]]), []);
});

Deno.test("a change is in points for a share and in percent otherwise, and blank when nothing moved", () => {
  deepStrictEqual(
    [
      change(0, 0.012261, "share"),
      change(0.5, 0.25, "share"),
      change(40, 360, "seconds"),
      change(200, 150, "count"),
      change(0, 5, "count"),
      change(7, 7, "count"),
      change(null, 7, "count"),
      change(7, null, "seconds"),
    ],
    [" (+1.2261 points)", " (-25.0000 points)", " (+800.0%)", " (-25.0%)", " (+)", "", "", ""],
  );
});

Deno.test("the comparison lists the runs, what differs, each metric with its change, and the cost", () => {
  const report = compareReport(runs);
  deepStrictEqual(
    report.split("\n").filter((line) => line.startsWith("#")),
    ["# Comparison of 2 runs", "## Variables that differ", "## Metrics", "## Cost"],
  );
  strictEqual(report.includes("| `offlineDuration` | 14400 | 60 |"), true);
  const duplicates = report.split("\n").find((line) => line.startsWith("| Dedup"))!;
  strictEqual(
    /\| 0%, reported \| [0-9.]+% \(\+[0-9.]+ points\), reported \|/.test(duplicates),
    true,
  );
  strictEqual(report.includes("| Crawl completeness | 100%, pass | 100%, pass |"), true);
  strictEqual(report.includes("| Read availability | not built | not built |"), true);
  const same = compareReport([runs[0], runs[0], runs[0]]);
  strictEqual(same.includes("# Comparison of 3 runs"), true);
  strictEqual(same.includes("No variable differs between these runs."), true);
});
