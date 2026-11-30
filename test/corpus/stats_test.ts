import { strictEqual } from "node:assert/strict";
import { assetAt, createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { corpusStats, exactSizes, statsTable } from "../../src/corpus/stats.ts";
import type { CorpusConfig } from "../../src/corpus/types/config.ts";

const SMALL: CorpusConfig = {
  ...DEFAULT_CORPUS,
  assetCount: 50_000,
  corpusSizeMax: 100e12 / 20_000,
};
const corpus = createCorpus(SMALL);

Deno.test("at small scale, every statistic meets its target (seed 1, 200,000 samples)", () => {
  const stats = corpusStats(corpus, 200_000, 2_000);
  const failing = stats.rows.filter((r) => !r.pass).map((r) => `${r.name}: ${r.measured}`);
  strictEqual(failing.length, 0, failing.join("; "));
});

Deno.test("the exact pass sums every asset", () => {
  const exact = exactSizes(corpus);
  const sizes = Array.from({ length: SMALL.assetCount }, (_, id) => assetAt(corpus, id).size);
  strictEqual(exact.total, sizes.reduce((a, b) => a + b, 0));
  strictEqual(exact.min, Math.min(...sizes));
  strictEqual(exact.max, Math.max(...sizes));
});

Deno.test("the table has a row per statistic", () => {
  const stats = corpusStats(corpus, 10_000, 100);
  strictEqual(statsTable(stats).split("\n").length, stats.rows.length + 2);
});
