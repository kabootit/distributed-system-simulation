/**
 * One run (ADR-0009): a checked configuration through the crawl, then its results and report,
 * and the folder under `runs/` that holds them. Nothing here touches the disk on its own: the
 * caller passes in how to write, so the only code with a write grant is a task.
 */
import { estimate, LIMITS, runFullScale } from "../crawl/full_scale.ts";
import { resolve, RUN_NAME } from "./config.ts";
import { reportOf } from "./report.ts";
import { buildResults } from "./results.ts";
import type { CrawlLimits } from "../crawl/types/full_scale.ts";
import type { RunConfig } from "../model/types/schemas.ts";
import type { Platform } from "./types/results.ts";
import type { FinishedRun, RunFiles, RunIo } from "./types/run.ts";

/** The folder every run writes under, and nothing writes outside. */
export const RUNS = "runs";

/** An instant as `YYYYMMDD-HHMMSS`, in UTC, so folders sort by time. */
export function stamp(at: Date): string {
  const iso = at.toISOString();
  return `${iso.slice(0, 10).replaceAll("-", "")}-${iso.slice(11, 19).replaceAll(":", "")}`;
}

/** The folder of a run that starts at `at`. Throws for a name that is not a run's. */
export function runFolder(name: string, at: Date): string {
  if (!RUN_NAME.test(name)) {
    throw new Error(`run name "${name}": lowercase letters, digits and hyphens, at most 41`);
  }
  return `${RUNS}/${stamp(at)}-${name}`;
}

/**
 * Why a configuration must not start, or undefined: a run that the estimate puts past a limit
 * does not run (docs/rules/working-together.md).
 */
export function refusal(config: RunConfig, limits: CrawlLimits = LIMITS): string | undefined {
  const expected = estimate(config.assetCount);
  if (expected.seconds > limits.wallSeconds) {
    return `the run would take about ${
      Math.round(expected.seconds)
    } s, past the limit of ${limits.wallSeconds} s on any run`;
  }
  if (expected.bytes > limits.memoryBytes) {
    return `the run would hold about ${(expected.bytes / 1e9).toFixed(1)} GB, past the limit of ${
      (limits.memoryBytes / 1e9).toFixed(0)
    } GB on any run`;
  }
  return undefined;
}

/** Run a configuration to its results and its three files. */
export async function runOnce(
  name: string,
  config: RunConfig,
  startedAt: Date,
  platform: Platform,
  limits: CrawlLimits = LIMITS,
): Promise<FinishedRun> {
  const result = await runFullScale(resolve(config, name), false, limits);
  const results = buildResults(name, config, result, limits, startedAt, platform);
  const files: RunFiles = {
    "config.json": `${JSON.stringify(config, null, 2)}\n`,
    "results.json": `${JSON.stringify(results, null, 2)}\n`,
    "report.md": reportOf(config, results, result, limits),
  };
  return { config, results, files };
}

/** Write a run's three files into its folder, and nothing else anywhere. */
export async function writeRun(folder: string, files: RunFiles, io: RunIo): Promise<void> {
  await io.mkdir(folder);
  await io.write(`${folder}/config.json`, files["config.json"]);
  await io.write(`${folder}/results.json`, files["results.json"]);
  await io.write(`${folder}/report.md`, files["report.md"]);
}
