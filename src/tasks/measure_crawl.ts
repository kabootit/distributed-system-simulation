/**
 * `deno task measure:crawl`: the spike behind ADR-0005, ADR-0006 and ADR-0007. It scores the
 * crawler's rules against ground truth over sampled pages of the target-scale corpus, then runs
 * the crawl to its completion signal six times (src/crawl/scenarios.ts): with one event per link
 * and with batched events, without churn, to check that batching changes no count; and under
 * default and harsh churn. Last, it times the crawl's link work across this machine's cores
 * (src/crawl/cores.ts). Options: `--assets=` per crawl (default 1,000,000), `--pages=` scored
 * (default 10,000) and `--link-pages=` for the cores measurement (default 200,000).
 */
import { createCorpus } from "../corpus/assets.ts";
import { DEFAULT_CORPUS } from "../corpus/config.ts";
import { DEFAULT_RULES } from "../crawl/canonical.ts";
import { coreCounts, coresTable, measureCores, sameWork } from "../crawl/cores.ts";
import { crawlTable, effortTable, runScenario, sameCounts, scenarios } from "../crawl/scenarios.ts";
import { scoreRules, scoreTable } from "../crawl/score.ts";
import { runTask } from "../shared/task.ts";

/** Wall seconds per asset per crawl, per scored page, and per page of the cores measurement. */
const SECONDS_PER_ASSET = 25e-6;
const SECONDS_PER_PAGE = 0.6e-3;
const SECONDS_PER_LINK_PAGE = 130e-6;

/** A numeric option's value, or its default when absent. */
function option(name: string, fallback: number): number {
  const arg = Deno.args.find((a) => a.startsWith(`--${name}=`));
  return arg === undefined ? fallback : Number(arg.slice(name.length + 3));
}

const count = (n: number): string => Math.round(n).toLocaleString("en-US");

await runTask(async () => {
  const assets = option("assets", 1_000_000);
  const pages = option("pages", 10_000);
  const linkPages = option("link-pages", 200_000);
  const whole = [assets, pages, linkPages].every((v) => Number.isSafeInteger(v) && v >= 1);
  if (!whole || assets > 2e7 || linkPages > 1e8) {
    console.error(
      "measure:crawl: --assets (up to 20,000,000), --pages and --link-pages (up to 100,000,000) " +
        "take positive whole numbers",
    );
    return 1;
  }
  const plan = scenarios(assets);
  const expected = plan.length * assets * SECONDS_PER_ASSET + pages * SECONDS_PER_PAGE +
    linkPages * SECONDS_PER_LINK_PAGE;
  console.log(
    `Expected: about ${Math.round(expected)} s, about ${
      (0.3 + assets * 600 / 1e9).toFixed(1)
    } GB of memory.\n`,
  );

  const start = performance.now();
  const score = scoreRules(createCorpus(DEFAULT_CORPUS), pages, DEFAULT_RULES);
  const links = score.reduce((sum, row) => sum + row.links, 0);
  const scoreSeconds = (performance.now() - start) / 1000;
  console.log(
    `The crawler's rules against ground truth, seed ${DEFAULT_CORPUS.seed}, ${
      count(DEFAULT_CORPUS.assetCount)
    } assets: ${count(pages)} sampled pages, ${count(links)} links, ${
      scoreSeconds.toFixed(1)
    } s; ${Deno.build.os} ${Deno.build.arch}, Deno ${Deno.version.deno}\n`,
  );
  console.log(scoreTable(score));

  const runs = plan.map(runScenario);
  console.log(`\nCrawls of ${count(assets)} assets, seed ${DEFAULT_CORPUS.seed}\n`);
  console.log(crawlTable(runs));
  console.log(`\nWhat each crawl cost the simulation\n`);
  console.log(effortTable(runs));
  const batchingHolds = sameCounts(runs[0].stats, runs[1].stats);
  console.log(
    `\nBatched events against one event per link: ${
      batchingHolds ? "identical counts" : "**counts differ**"
    } (assets done, duplicates, redirects, 404s, errors, empty pages)`,
  );
  console.log(`Resident memory after the crawls: ${(Deno.memoryUsage().rss / 1e6).toFixed(0)} MB`);

  const available = navigator.hardwareConcurrency;
  const cores = await measureCores(coreCounts(available), DEFAULT_CORPUS.assetCount, linkPages);
  const splitHolds = sameWork(cores);
  console.log(
    `\nThe crawl's link work across cores: ${count(linkPages)} pages of the ${
      count(DEFAULT_CORPUS.assetCount)
    }-asset corpus, ${available} cores available\n`,
  );
  console.log(coresTable(cores));
  console.log(
    `\nSplit across cores: ${
      splitHolds ? "identical counts at every core count" : "**counts differ**"
    } (${count(cores[0].work.links)} links, ${count(cores[0].work.followed)} followed)`,
  );

  const ok = batchingHolds && splitHolds && runs.every((run) => run.pass) &&
    score.every((row) => row.result !== "fail");
  return ok ? 0 : 1;
});
