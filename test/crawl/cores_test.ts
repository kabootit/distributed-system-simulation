import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { DEFAULT_RULES } from "../../src/crawl/canonical.ts";
import { coreCounts, coresTable, measureCores, sameWork } from "../../src/crawl/cores.ts";
import { linkWork } from "../../src/crawl/link_work.ts";
import type { CoreRun } from "../../src/crawl/types/cores.ts";

Deno.test("the core counts are 1, 2, 4, 8 and every core, up to what the machine has", () => {
  deepStrictEqual(coreCounts(10), [1, 2, 4, 8, 10]);
  deepStrictEqual(coreCounts(8), [1, 2, 4, 8]);
  deepStrictEqual(coreCounts(6), [1, 2, 4, 6]);
  deepStrictEqual(coreCounts(1), [1]);
});

Deno.test("worker threads find the same counts as the work done in one thread, at any split", async () => {
  const assetCount = 20_000;
  const pages = 400;
  const runs = await measureCores([1, 2, 4], assetCount, pages);
  const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount });
  const step = Math.floor(corpus.layout.pages / pages);
  const direct = linkWork(corpus, DEFAULT_RULES, 0, pages, step);
  deepStrictEqual(runs.map((run) => run.cores), [1, 2, 4]);
  runs.forEach((run) => deepStrictEqual(run.work, direct, `${run.cores} cores`));
  strictEqual(sameWork(runs), true);
  strictEqual(runs.every((run) => run.seconds > 0), true);
});

Deno.test("runs over the same pages with different counts are caught", () => {
  const run = (cores: number, links: number): CoreRun => ({
    cores,
    work: { pages: 100, links, followed: 50, assetLinks: 40 },
    seconds: 1,
  });
  strictEqual(sameWork([run(1, 4_400), run(2, 4_400)]), true);
  strictEqual(sameWork([run(1, 4_400), run(2, 4_399)]), false);
});

Deno.test("the table gives each run's rate and its speedup over the first", () => {
  const runs: CoreRun[] = [1, 4].map((cores) => ({
    cores,
    work: { pages: 1_000, links: 44_000, followed: 28_000, assetLinks: 27_000 },
    seconds: 2 / cores,
  }));
  const rows = coresTable(runs).split("\n");
  strictEqual(rows.length, 4);
  strictEqual(rows[2], "| 1 | 500 | 22,000 | 1.0x | 2.0 s |");
  strictEqual(rows[3], "| 4 | 2,000 | 88,000 | 4.0x | 0.5 s |");
});
