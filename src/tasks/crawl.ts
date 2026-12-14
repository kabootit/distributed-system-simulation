/**
 * `deno task crawl`: the crawl at full scale (ADR-0008, src/crawl/full_scale.ts). It crawls
 * website.com on the target's fleet under default churn, from the seed URL to the completion
 * signal, with the crawl loop split across threads, every fetch by ids on fetch threads, and 1%
 * of URLs also fetched by text. It stops and fails past 10 minutes of wall time or 16 GB of
 * resident memory. Options: `--assets=` (default 1,000,000,000), `--threads=` for loop threads
 * (default 3), `--fetch-threads=` (default 5; 0 makes each loop thread do its own fetches), and
 * `--profile`, which also times the phases of loop thread 0's windows.
 */
import { DEFAULT_CORPUS } from "../corpus/config.ts";
import {
  checksTable,
  estimate,
  FETCH_THREADS,
  LIMITS,
  limitsTable,
  LOOP_THREADS,
  profileTable,
  runFullScale,
  targetSetup,
} from "../crawl/full_scale.ts";
import { crawlTable, effortTable } from "../crawl/scenarios.ts";
import { runTask } from "../shared/task.ts";

/** The most assets a crawl takes: an asset's id must fit 32 bits, with room for the estimate. */
const MAX_ASSETS = 2_000_000_000;
const MAX_THREADS = 64;

/** A numeric option's value, or its default when absent. */
function option(name: string, fallback: number): number {
  const arg = Deno.args.find((a) => a.startsWith(`--${name}=`));
  return arg === undefined ? fallback : Number(arg.slice(name.length + 3));
}

const count = (n: number): string => Math.round(n).toLocaleString("en-US");

await runTask(async () => {
  const assets = option("assets", DEFAULT_CORPUS.assetCount);
  const threads = option("threads", LOOP_THREADS);
  const fetchThreads = option("fetch-threads", FETCH_THREADS);
  const profile = Deno.args.includes("--profile");
  const valid = Number.isSafeInteger(assets) && assets >= 1_000 && assets <= MAX_ASSETS &&
    Number.isSafeInteger(threads) && threads >= 1 && threads <= MAX_THREADS &&
    Number.isSafeInteger(fetchThreads) && fetchThreads >= 0 && fetchThreads <= MAX_THREADS;
  if (!valid) {
    console.error(
      `crawl: --assets takes a whole number from 1,000 to ${count(MAX_ASSETS)}, --threads one ` +
        `from 1 to ${MAX_THREADS}, and --fetch-threads one from 0 to ${MAX_THREADS}`,
    );
    return 1;
  }
  const expected = estimate(assets);
  console.log(
    `Crawl of ${count(assets)} assets, seed ${DEFAULT_CORPUS.seed}, on ${threads} loop threads ` +
      `and ${fetchThreads} fetch threads; ${Deno.build.os} ${Deno.build.arch}, Deno ` +
      `${Deno.version.deno}\n` +
      `Expected: about ${Math.round(expected.seconds)} s and ${
        (expected.bytes / 1e9).toFixed(1)
      } GB of memory. Limits: ${LIMITS.wallSeconds} s and ${
        (LIMITS.memoryBytes / 1e9).toFixed(0)
      } GB.\n`,
  );

  const result = await runFullScale(targetSetup(assets, threads, fetchThreads), profile);
  const { run } = result;
  if (run.stats.stoppedBy !== undefined) {
    console.log(`**Stopped: the crawl passed its ${run.stats.stoppedBy}.**\n`);
  }
  console.log(limitsTable(run.stats));
  console.log(`\nWhat validates the run\n`);
  console.log(checksTable(result));
  console.log(`\nThe crawl\n`);
  console.log(crawlTable([run]));
  console.log(`\nWhat the crawl cost the simulation\n`);
  console.log(effortTable([run]));
  const s = run.stats;
  console.log(
    `\nLinks a fetch found already seen: ${count(s.linksSeenAhead)} of ${count(s.linksSent)} (${
      (100 * s.linksSeenAhead / s.linksSent).toFixed(1)
    }%). Waits for a fetch thread: ${count(s.resultWaits)}. Non-asset URLs: ${count(s.otherUrls)}.`,
  );
  if (profile) console.log(`\n${profileTable(s)}`);
  return result.pass ? 0 : 1;
});
