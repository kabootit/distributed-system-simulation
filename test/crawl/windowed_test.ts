import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { DEFAULT_CRAWL, runCrawl } from "../../src/crawl/crawl.ts";
import { DUPLICATE_BOUND, sameCounts } from "../../src/crawl/scenarios.ts";
import { runWindowed } from "../../src/crawl/windowed.ts";
import { DEFAULT_FLEET, SECOND } from "../../src/sim/fleet.ts";
import type { CrawlConfig, CrawlStats } from "../../src/crawl/types/crawl.ts";
import type { FleetConfig } from "../../src/sim/types/fleet.ts";

const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 20_000 });

/**
 * A small fleet: 200 nodes on 4 shards, fetching by ids. Each crawl here takes well under a
 * second; the wall limit of 20 s is there so that threads stuck on each other fail a test
 * instead of hanging it.
 */
const FLEET: FleetConfig = { ...DEFAULT_FLEET, nodeCount: 200 };
const CALM: CrawlConfig = { ...DEFAULT_CRAWL, shards: 4, churn: false, wallLimit: 20 };

/** Harsh churn: nodes offline 1 minute on average and online 9, so owners and workers drop often. */
const HARSH: FleetConfig = { ...FLEET, offlineDuration: 60 * SECOND };
const STORMY: CrawlConfig = { ...CALM, churn: true };

/** The crawl ended on its completion signal with every reachable asset done and nothing left. */
const complete = (stats: CrawlStats): boolean =>
  stats.completedAt !== undefined && stats.stoppedBy === undefined &&
  stats.assetsDone === stats.reachable && stats.unfinished === 0 && stats.unackedAtDone === 0;

/**
 * What a crawl observed, without what the machine and the layout of threads decide: time,
 * memory, waits, the simulation's own events, links a fetch found seen ahead, and text checks.
 */
const observed = (stats: CrawlStats): CrawlStats => ({
  ...stats,
  events: 0,
  seconds: 0,
  memoryBytes: 0,
  peakRss: 0,
  resultWaits: 0,
  linksSeenAhead: 0,
  loopSeconds: {},
  sampled: 0,
});

/** Run crawls one after another, each as [fleet, config, loop threads, fetch threads]. */
function runAll(runs: [FleetConfig, CrawlConfig, number, number][]): Promise<CrawlStats[]> {
  return runs.reduce(
    async (done: Promise<CrawlStats[]>, [fleet, config, threads, fetch]): Promise<CrawlStats[]> => [
      ...await done,
      await runWindowed(corpus, fleet, config, threads, fetch),
    ],
    Promise.resolve([]),
  );
}

Deno.test("without churn the windowed crawl reaches every reachable asset once, and every link arrives", async () => {
  const stats = await runWindowed(corpus, FLEET, CALM, 1);
  strictEqual(complete(stats), true);
  strictEqual(stats.duplicateFetches, 0);
  strictEqual(stats.fetches > stats.assetsDone, true, "other URLs are fetched too");
  strictEqual(stats.linksReceived, stats.linksSent + 1, "every link sent, and the seed URL");
  strictEqual(stats.sampled > 0 && stats.mismatches === 0, true, "the text checks ran and agreed");
  strictEqual(stats.bytesFetched > 0 && stats.linksSeenAhead > 0, true);
});

Deno.test("the same seed gives the same crawl on any loop threads, with or without fetch threads (calm, and harsh churn with seeds 1 and 2)", async () => {
  const cases: [FleetConfig, CrawlConfig][] = [
    [FLEET, CALM],
    [{ ...HARSH, seed: 1 }, STORMY],
    [{ ...HARSH, seed: 2 }, STORMY],
  ];
  const layouts = [[2, 0], [3, 0], [4, 0], [1, 1], [2, 2]];
  for (const [fleet, config] of cases) {
    const [one, ...others] = await runAll(
      [[1, 0], ...layouts].map(([threads, fetch]) => [fleet, config, threads, fetch]),
    );
    strictEqual(complete(one), true);
    strictEqual(one.duplicateFetches > 0, config.churn, "churn costs duplicates");
    others.forEach((stats, i) => {
      deepStrictEqual(observed(stats), observed(one), `seed ${fleet.seed}, layout ${layouts[i]}`);
      strictEqual(stats.sampled > 0 && stats.mismatches === 0, true);
    });
  }
});

Deno.test("loop threads with no shard of their own change nothing", async () => {
  const config: CrawlConfig = { ...STORMY, shards: 1 };
  const [one, three] = await runAll([[HARSH, config, 1, 0], [HARSH, config, 3, 0]]);
  strictEqual(complete(one), true);
  deepStrictEqual(observed(three), observed(one));
});

Deno.test("without churn the windowed crawl counts what the one loop counts (seeds 1 to 3)", async () => {
  for (const seed of [1, 2, 3]) {
    const fleet: FleetConfig = { ...FLEET, seed };
    const reference = runCrawl(corpus, fleet, CALM);
    const windowed = await runWindowed(corpus, fleet, CALM, 2);
    strictEqual(complete(windowed), true, `seed ${seed}`);
    strictEqual(sameCounts(windowed, reference), true, `seed ${seed}`);
  }
});

Deno.test("under harsh churn the windowed crawl's duplicates sit within 30% of the one loop's (seeds 1 to 6)", async () => {
  // 40 nodes on 4 shards: full batches, so a worker that leaves has usually fetched part of one.
  const larger = createCorpus({ ...DEFAULT_CORPUS, assetCount: 50_000 });
  let reference = 0;
  let windowed = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const fleet: FleetConfig = { ...HARSH, nodeCount: 40, seed };
    reference += runCrawl(larger, fleet, STORMY).duplicateFetches;
    const stats = await runWindowed(larger, fleet, STORMY, 1);
    strictEqual(complete(stats), true, `seed ${seed}`);
    windowed += stats.duplicateFetches;
  }
  strictEqual(reference > 2_000, true, `the one loop: ${reference}`);
  strictEqual(
    Math.abs(windowed / reference - 1) < DUPLICATE_BOUND,
    true,
    `${windowed} against ${reference}`,
  );
});

Deno.test("the completion signal never comes while work is left (seeds 1 to 5, harsh churn, 2 loop threads)", async () => {
  const runs = await runAll(
    [1, 2, 3, 4, 5].map((seed) => [{ ...HARSH, seed }, STORMY, 2, 0]),
  );
  runs.forEach((stats, i) => strictEqual(complete(stats), true, `seed ${i + 1}`));
});

Deno.test("links from a worker that has left since it sent them are not delivered (seeds 1 to 3)", async () => {
  // A shard lease of 1 s on 64 shards: shards often have no owner, so links wait at their
  // shard, and some of their senders leave in the meantime.
  const config: CrawlConfig = { ...STORMY, shards: 64, shardLease: SECOND };
  const runs = await runAll([1, 2, 3].map((seed) => [{ ...HARSH, seed }, config, 2, 0]));
  runs.forEach((stats, i) => {
    strictEqual(complete(stats), true, `seed ${i + 1}`);
    strictEqual(stats.linkResends > 0, true, "links waited for an owner");
    strictEqual(
      stats.linksReceived < stats.linksSent + 1,
      true,
      `seed ${i + 1}: ${stats.linksReceived} received of ${stats.linksSent} sent`,
    );
  });
});

Deno.test("a windowed crawl past its wall limit or its memory limit stops on every thread and says so", async () => {
  const [wall, memory, threaded] = await runAll([
    [FLEET, { ...CALM, wallLimit: 0 }, 1, 0],
    [FLEET, { ...CALM, memoryLimit: 1 }, 1, 0],
    [FLEET, { ...CALM, wallLimit: 0 }, 3, 2],
  ]);
  deepStrictEqual([wall.stoppedBy, wall.completedAt], ["wallLimit", undefined]);
  deepStrictEqual([memory.stoppedBy, memory.completedAt], ["memoryLimit", undefined]);
  deepStrictEqual([threaded.stoppedBy, threaded.completedAt], ["wallLimit", undefined]);
  strictEqual(wall.assetsDone < wall.reachable && memory.peakRss > 1, true);
});

Deno.test("a windowed crawl stopped by its time limit reports no completion", async () => {
  const [stats] = await runAll([[FLEET, { ...CALM, timeLimit: 5 * SECOND }, 2, 0]]);
  deepStrictEqual([stats.completedAt, stats.stoppedBy], [undefined, undefined]);
  strictEqual(stats.assetsDone > 0 && stats.assetsDone < stats.reachable, true);
});

Deno.test("with the profile on, the crawl reports loop thread 0's time by phase of a window", async () => {
  const [plain, timed] = await runAll([
    [FLEET, CALM, 2, 0],
    [FLEET, { ...CALM, profile: true }, 2, 0],
  ]);
  deepStrictEqual(plain.loopSeconds, {});
  deepStrictEqual(Object.keys(timed.loopSeconds).sort(), ["events", "fetchRing", "mail", "meet"]);
  deepStrictEqual(observed(timed), observed(plain), "timing changes no count");
});

Deno.test("the windowed engine takes the id path with batched events only", async () => {
  await rejects(runWindowed(corpus, FLEET, { ...CALM, work: "text" }, 1), /windowed engine/);
  await rejects(runWindowed(corpus, FLEET, { ...CALM, eventMode: "perLink" }, 1), /windowed/);
});
