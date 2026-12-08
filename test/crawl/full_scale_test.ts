import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { assetAt, createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import {
  checkBytes,
  checksTable,
  estimate,
  FETCH_THREADS,
  fullScale,
  LIMITS,
  limitsTable,
  LOOP_THREADS,
  profileTable,
  runFullScale,
} from "../../src/crawl/full_scale.ts";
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

Deno.test("the full-scale scenario is the target's fleet under default churn, by ids, on the windowed engine", () => {
  const scenario = fullScale(ASSETS, LOOP_THREADS, FETCH_THREADS);
  deepStrictEqual(
    [scenario.nodes, scenario.shards, scenario.churn, scenario.work, scenario.eventMode],
    [DEFAULT_FLEET.nodeCount, 1_024, "default", "ids", "batched"],
  );
  deepStrictEqual(
    [scenario.engine, scenario.threads, scenario.fetchThreads, scenario.assets],
    ["windowed", 3, 5, ASSETS],
  );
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
  const inside = await runFullScale(ASSETS, 2, 1, true);
  const { stats } = inside.run;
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

  const past = await runFullScale(ASSETS, 2, 1, false, { wallSeconds: 0, memoryBytes: 16e9 });
  strictEqual(past.pass, false);
  strictEqual(past.run.stats.stoppedBy, "wallLimit");
  strictEqual(
    limitsTable(past.run.stats, { wallSeconds: 0, memoryBytes: 16e9 }).includes("**fail**"),
    true,
  );
  strictEqual(checksTable(past).includes("**fail**"), true);
  strictEqual(profileTable(past.run.stats), "", "no profile, no table");
});
