import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { DEFAULT_RULES } from "../../src/crawl/canonical.ts";
import { DEFAULT_CRAWL, runCrawl } from "../../src/crawl/crawl.ts";
import { sameCounts } from "../../src/crawl/scenarios.ts";
import { DEFAULT_FLEET, SECOND } from "../../src/sim/fleet.ts";
import type { CrawlConfig, CrawlStats } from "../../src/crawl/types/crawl.ts";
import type { FleetConfig } from "../../src/sim/types/fleet.ts";

const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 20_000 });

/** A small fleet: 200 nodes on 4 shards. */
const FLEET: FleetConfig = { ...DEFAULT_FLEET, nodeCount: 200 };
const CALM: CrawlConfig = { ...DEFAULT_CRAWL, shards: 4, churn: false };

/** Harsh churn: nodes offline 1 minute on average and online 9, so owners and workers drop often. */
const HARSH: FleetConfig = { ...FLEET, offlineDuration: 60 * SECOND };
const STORMY: CrawlConfig = { ...CALM, churn: true };

/** The crawl ended on its completion signal with every reachable asset done and nothing left. */
const complete = (stats: CrawlStats): boolean =>
  stats.completedAt !== undefined && stats.assetsDone === stats.reachable &&
  stats.unfinished === 0 && stats.unackedAtDone === 0;

Deno.test("without churn the crawl reaches every reachable asset once, and no orphan", () => {
  const stats = runCrawl(corpus, FLEET, CALM);
  strictEqual(complete(stats), true);
  strictEqual(stats.reachable, corpus.layout.reachable);
  strictEqual(stats.duplicateFetches, 0);
  strictEqual(stats.batchesExpired + stats.ownerChanges + stats.linkResends, 0);
  strictEqual(stats.outcomes.stored - stats.storedOther, stats.reachable, "assets stored");
});

Deno.test("one event per link and batched events give the same counts", () => {
  const perLink = runCrawl(corpus, FLEET, { ...CALM, eventMode: "perLink" });
  const batched = runCrawl(corpus, FLEET, { ...CALM, eventMode: "batched" });
  strictEqual(complete(perLink) && complete(batched), true);
  strictEqual(sameCounts(perLink, batched), true);
  strictEqual(perLink.messages > 0 && perLink.events > 10 * batched.events, true);
});

Deno.test("under harsh churn every reachable asset is still crawled, at the cost of duplicates (seeds 1 to 3)", () => {
  for (const seed of [1, 2, 3]) {
    for (const eventMode of ["perLink", "batched"] as const) {
      const stats = runCrawl(corpus, { ...HARSH, seed }, { ...STORMY, eventMode });
      strictEqual(complete(stats), true, `seed ${seed}, ${eventMode}: ${stats.assetsDone}`);
      strictEqual(stats.batchesExpired > 0, true, `seed ${seed}, ${eventMode}: batches expired`);
    }
  }
});

Deno.test("the completion signal never comes while work is left (seeds 1 to 5, harsh churn)", () => {
  const early = [1, 2, 3, 4, 5]
    .map((seed) => runCrawl(corpus, { ...HARSH, seed }, STORMY))
    .filter((stats) => stats.completedAt !== undefined && stats.unfinished > 0);
  deepStrictEqual(early, []);
});

Deno.test("a shard whose owner stays offline gets a new owner, and the crawl still completes", () => {
  // 64 shards on 200 nodes under harsh churn, with a 1-second lease: some owner outlasts it.
  const stats = runCrawl(corpus, HARSH, { ...STORMY, shards: 64, shardLease: SECOND });
  strictEqual(complete(stats), true);
  strictEqual(stats.ownerChanges > 0 && stats.shardStall > 0, true, `${stats.ownerChanges}`);
});

Deno.test("a crawl stopped by its time limit reports no completion", () => {
  const stats = runCrawl(corpus, FLEET, { ...CALM, timeLimit: 5 * SECOND });
  strictEqual(stats.completedAt, undefined);
  strictEqual(stats.assetsDone < stats.reachable, true);
});

Deno.test("a tight depth limit loses assets, and the default limit leaves headroom", () => {
  const tight = runCrawl(corpus, FLEET, { ...CALM, rules: { ...DEFAULT_RULES, depthLimit: 4 } });
  strictEqual(tight.assetsDone < tight.reachable && tight.skips.tooDeep > 0, true);
  const loose = runCrawl(corpus, FLEET, CALM);
  strictEqual(2 * loose.deepestAsset <= DEFAULT_RULES.depthLimit, true, `${loose.deepestAsset}`);
});

Deno.test("trap pages inside the depth limit are stored, and their number stays bounded", () => {
  const stats = runCrawl(corpus, FLEET, CALM);
  strictEqual(stats.storedOther > 0 && stats.storedOther < 2_000, true, `${stats.storedOther}`);
});

Deno.test("the same seed gives the same crawl", () => {
  const run = (): CrawlStats => ({
    ...runCrawl(corpus, HARSH, STORMY),
    seconds: 0,
    memoryBytes: 0,
  });
  deepStrictEqual(run(), run());
});

Deno.test("the signal stays safe when the group polls ten times a second (seeds 1 to 3, both modes)", () => {
  // Frequent polls give a single idle report, or a link still in flight, every chance to mislead.
  for (const seed of [1, 2, 3]) {
    for (const eventMode of ["perLink", "batched"] as const) {
      const config: CrawlConfig = { ...CALM, eventMode, snapshotEvery: SECOND / 10 };
      const stats = runCrawl(corpus, { ...FLEET, seed }, config);
      strictEqual(complete(stats), true, `seed ${seed}, ${eventMode}: ${stats.assetsDone}`);
    }
  }
});

Deno.test("batched events count the duplicates one event per link does (seeds 1 and 2, harsh churn, 30%)", () => {
  // 10 nodes on one shard: full batches, so a worker that leaves has usually fetched part of one.
  const larger = createCorpus({ ...DEFAULT_CORPUS, assetCount: 50_000 });
  const duplicates = (eventMode: CrawlConfig["eventMode"]): number =>
    [1, 2].reduce((sum, seed) => {
      const fleet: FleetConfig = { ...HARSH, nodeCount: 10, seed };
      return sum + runCrawl(larger, fleet, { ...STORMY, shards: 1, eventMode }).duplicateFetches;
    }, 0);
  const perLink = duplicates("perLink");
  const batched = duplicates("batched");
  strictEqual(perLink > 200, true, `one event per link: ${perLink}`);
  strictEqual(Math.abs(batched / perLink - 1) < 0.3, true, `${batched} against ${perLink}`);
});

Deno.test("a batch whose worker stays away goes out again when its lease runs out", () => {
  // 40 busy nodes that leave for 5 minutes on average, longer than the crawl: only the lease's
  // timer, 60 seconds, brings a lost batch back in time, not the worker's return (seed 2).
  const away: FleetConfig = {
    ...FLEET,
    nodeCount: 40,
    offlineFraction: 0.2,
    offlineDuration: 5 * 60 * SECOND,
    offlineDistribution: "exponential",
    seed: 2,
  };
  const stats = runCrawl(corpus, away, { ...STORMY, shards: 1 });
  strictEqual(complete(stats), true);
  strictEqual(stats.batchesExpired > 0, true, `batches expired: ${stats.batchesExpired}`);
  strictEqual(stats.completedAt! < 4 * 60 * SECOND, true, `completed at ${stats.completedAt}`);
});
