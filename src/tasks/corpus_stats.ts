/**
 * `deno task corpus:stats`: the corpus's statistics against their targets at the default (target)
 * scale (src/corpus/stats.ts). Options: `--sample=<assets>` (default 10,000,000),
 * `--pages=<pages>` (default 50,000), and `--exact`, which then streams every id for the exact
 * total, after printing how long that should take.
 */
import { createCorpus } from "../corpus/assets.ts";
import { DEFAULT_CORPUS } from "../corpus/config.ts";
import { corpusStats, exactSizes, statsTable } from "../corpus/stats.ts";
import { runTask } from "../shared/task.ts";

/** A numeric option's value, or its default when absent. */
function option(name: string, fallback: number): number {
  const arg = Deno.args.find((a) => a.startsWith(`--${name}=`));
  return arg === undefined ? fallback : Number(arg.slice(name.length + 3));
}

await runTask(() => {
  const sample = option("sample", 10_000_000);
  const pages = option("pages", 50_000);
  if (!Number.isSafeInteger(sample) || sample < 1 || !Number.isSafeInteger(pages) || pages < 1) {
    console.error("corpus:stats: --sample and --pages take positive whole numbers");
    return Promise.resolve(1);
  }
  const corpus = createCorpus(DEFAULT_CORPUS);
  const stats = corpusStats(corpus, sample, pages);
  console.log(
    `Corpus statistics, seed ${DEFAULT_CORPUS.seed}, ${
      DEFAULT_CORPUS.assetCount.toLocaleString("en-US")
    } assets: ${sample.toLocaleString("en-US")} sampled assets, ${
      pages.toLocaleString("en-US")
    } sampled pages, ${stats.seconds.toFixed(1)} s, ${
      Math.round(stats.assetsPerSecond).toLocaleString("en-US")
    } assets a second\n`,
  );
  console.log(statsTable(stats));

  if (Deno.args.includes("--exact")) {
    const expected = DEFAULT_CORPUS.assetCount / stats.assetsPerSecond;
    console.log(`\nExact pass over every id: expected about ${Math.round(expected)} s.`);
    const exact = exactSizes(corpus);
    console.log(
      `Exact: total ${(exact.total / 1e12).toFixed(2)} TB, smallest ${exact.min} B, largest ${
        (exact.max / 1e6).toFixed(1)
      } MB, ${exact.seconds.toFixed(0)} s.`,
    );
  }
  return Promise.resolve(stats.rows.every((r) => r.pass) ? 0 : 1);
});
