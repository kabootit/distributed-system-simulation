/**
 * `deno task run`: one run of the simulation (ADR-0009). It takes its configuration from a
 * preset (`--preset=target`, `quick` or `harsh-churn`; `quick` when none is named), then a
 * config file in `configs/` (`--config=configs/<file>.json`), then any number of overrides
 * (`--set name=value`). It prints what the run changes and what it should cost, does not start
 * a run it expects to pass 10 minutes or 16 GB, crawls, and writes `runs/<time>-<name>/` with
 * `config.json`, `results.json` and `report.md`. `--name=` names the run. Exit 0 only when
 * every metric with a goal meets it.
 */
import { estimate, LIMITS } from "../crawl/full_scale.ts";
import { layer, readArgs } from "../run/config.ts";
import { differencesTable, metricsTable } from "../run/report.ts";
import { refusal, runFolder, runOnce, writeRun } from "../run/run.ts";
import { runTask } from "../shared/task.ts";
import type { RunIo } from "../run/types/run.ts";

/** The disk, for a task that holds `--allow-write=runs`. */
const DISK: RunIo = {
  mkdir: (path) => Deno.mkdir(path, { recursive: true }),
  write: (path, text) => Deno.writeTextFile(path, text),
};

/** A config file's contents, or a problem to print. */
async function readFile(path: string): Promise<{ value: unknown } | { problem: string }> {
  try {
    return { value: JSON.parse(await Deno.readTextFile(path)) };
  } catch (error) {
    return { problem: `${path}: ${error instanceof Error ? error.message : "not readable"}` };
  }
}

await runTask(async () => {
  const read = readArgs(Deno.args);
  if (!read.ok) {
    read.problems.forEach((problem) => console.error(`run: ${problem}`));
    return 1;
  }
  const { preset, file, name, sets } = read.args;
  const fromFile = file === undefined ? { value: undefined } : await readFile(file);
  if ("problem" in fromFile) {
    console.error(`run: ${fromFile.problem}`);
    return 1;
  }
  const parsed = layer(preset, fromFile.value, sets);
  if (!parsed.ok) {
    parsed.problems.forEach((problem) => console.error(`run: ${problem}`));
    return 1;
  }
  const config = parsed.config;
  const expected = estimate(config.assetCount);
  console.log(`Run "${name}", from the preset \`${preset}\`.\n`);
  console.log(differencesTable(config));
  console.log(
    `\nExpected: about ${Math.round(expected.seconds)} s and ${
      (expected.bytes / 1e9).toFixed(1)
    } GB of memory, by the number of assets alone. Limits: ${LIMITS.wallSeconds} s and ${
      (LIMITS.memoryBytes / 1e9).toFixed(0)
    } GB.\n`,
  );
  const no = refusal(config);
  if (no !== undefined) {
    console.error(`run: ${no}, so it does not start.`);
    return 1;
  }

  const startedAt = new Date();
  const folder = runFolder(name, startedAt);
  const platform = { os: Deno.build.os, arch: Deno.build.arch, deno: Deno.version.deno };
  const { results, files } = await runOnce(name, config, startedAt, platform);
  await writeRun(folder, files, DISK);
  console.log(metricsTable(results.metrics));
  console.log(
    `\nWall time ${results.cost.wallSeconds.toFixed(1)} s, highest resident memory ${
      (results.cost.peakRssBytes / 1e9).toFixed(2)
    } GB. Result: ${results.pass ? "pass" : "**fail**"}.`,
  );
  console.log(`\nWrote ${folder}/: config.json, results.json and report.md.`);
  return results.pass ? 0 : 1;
});
