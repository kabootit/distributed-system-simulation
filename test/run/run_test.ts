import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { parseConfig, resultsSchema } from "../../src/model/schemas.ts";
import { layer } from "../../src/run/config.ts";
import { refusal, runFolder, runOnce, stamp, writeRun } from "../../src/run/run.ts";
import type { RunConfig } from "../../src/model/types/schemas.ts";
import type { Platform } from "../../src/run/types/results.ts";
import type { RunIo } from "../../src/run/types/run.ts";

const PLATFORM: Platform = { os: "darwin", arch: "aarch64", deno: "2.9.8" };
const AT = new Date("2026-12-07T21:08:33.456Z");

/** A crawl small enough for a test: 20,000 assets, 200 nodes, 4 shards, 2 loop threads. */
function small(sets: string[] = []): RunConfig {
  const parsed = layer("quick", {
    assetCount: 20_000,
    nodeCount: 200,
    frontierShards: 4,
    loopThreads: 2,
    fetchThreads: 0,
  }, sets);
  if (!parsed.ok) throw new Error(parsed.problems.join("; "));
  return parsed.config;
}

Deno.test("a run's folder is runs/, the UTC time, then the name", () => {
  strictEqual(stamp(AT), "20261207-210833");
  strictEqual(runFolder("quick", AT), "runs/20261207-210833-quick");
  strictEqual(runFolder("night-run-2", AT), "runs/20261207-210833-night-run-2");
});

Deno.test("a name that could leave runs/ gets no folder", () => {
  ["..", "../x", "a/b", "/abs", "", "A", "a b", "a.b", "-a", "a".repeat(42)].forEach((name) =>
    throws(() => runFolder(name, AT), /run name/, name)
  );
});

Deno.test("a configuration the estimate puts past a limit does not start", () => {
  strictEqual(refusal(small()), undefined);
  const target = parseConfig({});
  strictEqual(target.ok && refusal(target.config), undefined, "the target fits");
  const double = parseConfig({ assetCount: 2_000_000_000 });
  strictEqual(double.ok && /past the limit of 600 s/.test(refusal(double.config) ?? ""), true);
  strictEqual(
    /past the limit of 1 GB/.test(refusal(small(), { wallSeconds: 600, memoryBytes: 1e9 }) ?? ""),
    true,
  );
});

Deno.test("a run gives results its schema accepts, three files, and the same numbers again from the same seed", async () => {
  const config = small();
  const first = await runOnce("small", config, AT, PLATFORM);
  const again = await runOnce("small", config, new Date("2026-12-08T00:00:00Z"), PLATFORM);
  strictEqual(first.results.pass, true);
  strictEqual(resultsSchema.safeParse(first.results).success, true);
  deepStrictEqual(again.results.metrics, first.results.metrics, "the same metrics");
  deepStrictEqual(again.results.crawl, first.results.crawl, "the same counts");
  deepStrictEqual(Object.keys(first.files), ["config.json", "results.json", "report.md"]);
  deepStrictEqual(JSON.parse(first.files["config.json"]), config);
  deepStrictEqual(JSON.parse(first.files["results.json"]), first.results);
  strictEqual(first.files["report.md"].startsWith("# Run report: small\n"), true);

  const other = await runOnce("small", small(["seed=2"]), AT, PLATFORM);
  strictEqual(other.results.pass, true);
  strictEqual(
    JSON.stringify(other.results.crawl) === JSON.stringify(first.results.crawl),
    false,
    "another seed, another crawl",
  );
});

Deno.test("a run past its limit fails, and its results say which limit", async () => {
  const stopped = await runOnce("small", small(), AT, PLATFORM, {
    wallSeconds: 0,
    memoryBytes: 16e9,
  });
  deepStrictEqual([stopped.results.pass, stopped.results.crawl.stoppedBy], [false, "wallLimit"]);
  strictEqual(stopped.files["report.md"].includes("**Result: fail.**"), true);
  strictEqual(stopped.files["report.md"].includes("passed its wallLimit and stopped"), true);
});

Deno.test("writing a run makes its folder and exactly its three files", async () => {
  const made: string[] = [];
  const written = new Map<string, string>();
  const io: RunIo = {
    mkdir: (path) => Promise.resolve(void made.push(path)),
    write: (path, text) => Promise.resolve(void written.set(path, text)),
  };
  const files = { "config.json": "{}\n", "results.json": "[]\n", "report.md": "# r\n" };
  await writeRun("runs/20261207-210833-quick", files, io);
  deepStrictEqual(made, ["runs/20261207-210833-quick"]);
  deepStrictEqual([...written], [
    ["runs/20261207-210833-quick/config.json", "{}\n"],
    ["runs/20261207-210833-quick/results.json", "[]\n"],
    ["runs/20261207-210833-quick/report.md", "# r\n"],
  ]);
});
