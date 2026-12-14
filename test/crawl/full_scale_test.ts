import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { assetAt, createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import {
  checkBytes,
  checksTable,
  estimate,
  FETCH_THREADS,
  LIMITS,
  limitsTable,
  LOOP_THREADS,
  profileTable,
  runFullScale,
  targetSetup,
} from "../../src/crawl/full_scale.ts";
import { DEFAULT_CRAWL } from "../../src/crawl/crawl.ts";
import { DEFAULT_FLEET } from "../../src/sim/fleet.ts";

const ASSETS = 20_000;

Deno.test("the crawl's limits are 10 minutes of wall time and 16 GB of resident memory", () => {
  deepStrictEqual(LIMITS, { wallSeconds: 600, memoryBytes: 16e9 });
});

Deno.test("the estimate for the target scale sits inside both limits, and grows with the assets", () => {
  const target = estimate(DEFAULT_CORPUS.assetCount);
  strictEqual(target.seconds < LIMITS.wallSeconds && target.bytes < LIMITS.memoryBytes, true);
  const tenth = estimate(DEFAULT_CORPUS.assetCount / 10);
  strictEqual(tenth.seconds < target.seconds && tenth.bytes < target.bytes, true);
});

Deno.test("the target's setup is every default: the full fleet, default churn, by ids, 3 loop and 5 fetch threads", () => {
  const setup = targetSetup(ASSETS, LOOP_THREADS, FETCH_THREADS);
  deepStrictEqual(setup.corpus, { ...DEFAULT_CORPUS, assetCount: ASSETS });
  strictEqual(setup.fleet, DEFAULT_FLEET);
  strictEqual(setup.crawl, DEFAULT_CRAWL);
  deepStrictEqual(
    [setup.fleet.nodeCount, setup.crawl.shards, setup.crawl.work, setup.crawl.eventMode],
    [100_000, 1_024, "ids", "batched"],
  );
  deepStrictEqual([setup.threads, setup.fetchThreads], [3, 5]);
});

Deno.test("the bytes check puts the corpus's own total within its sample's error, and a wrong total far outside", () => {
  const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: ASSETS });
  const total = Array.from({ length: corpus.layout.reachable }, (_, id) => assetAt(corpus, id).size)
    .reduce((sum, size) => sum + size, 0);
  const right = checkBytes(corpus, total, 50_000);
  strictEqual(right.apart < 3, true, `${right.apart} standard errors apart`);
  // Asset sizes have a long tail: 50,000 samples leave a standard error of about 5%.
  strictEqual(right.standardError > 0 && right.standardError < 0.1 * total, true);
  const wrong = checkBytes(corpus, 1.5 * total, 50_000);
  strictEqual(wrong.apart > 5, true, `${wrong.apart} standard errors apart`);
});

Deno.test("a full-scale run inside its limits passes every check, and one past a limit fails", async () => {
  const inside = await runFullScale(targetSetup(ASSETS, 2, 1), true);
  const { stats, scenario } = inside.run;
  deepStrictEqual(
    [scenario.assets, scenario.nodes, scenario.shards, scenario.engine, scenario.threads],
    [ASSETS, 100_000, 1_024, "windowed", 2],
  );
  strictEqual(inside.pass && inside.run.pass, true);
  strictEqual(stats.assetsDone, stats.reachable);
  strictEqual(inside.bytes.fetched, stats.bytesFetched);
  strictEqual(inside.bytes.apart <= 5, true, `${inside.bytes.apart} standard errors apart`);
  deepStrictEqual(
    limitsTable(stats).split("\n").slice(2).map((row) => row.endsWith("| pass |")),
    [true, true],
  );
  deepStrictEqual(
    checksTable(inside).split("\n").slice(2).map((row) => row.endsWith("| pass |")),
    [true, true, true, true],
  );
  strictEqual(profileTable(stats).includes("| all of the above |"), true);

  const past = await runFullScale(targetSetup(ASSETS, 2, 1), false, {
    wallSeconds: 0,
    memoryBytes: 16e9,
  });
  strictEqual(past.pass, false);
  strictEqual(past.run.stats.stoppedBy, "wallLimit");
  strictEqual(
    limitsTable(past.run.stats, { wallSeconds: 0, memoryBytes: 16e9 }).includes("**fail**"),
    true,
  );
  strictEqual(checksTable(past).includes("**fail**"), true);
  strictEqual(profileTable(past.run.stats), "", "no profile, no table");
});
