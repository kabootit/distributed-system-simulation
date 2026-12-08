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

/** A small fleet: 200 nodes on 4 shards. The crawl fetches by URL text, the reference. */
const FLEET: FleetConfig = { ...DEFAULT_FLEET, nodeCount: 200 };
const CALM: CrawlConfig = { ...DEFAULT_CRAWL, shards: 4, churn: false, work: "text" };

/** Harsh churn: nodes offline 1 minute on average and online 9, so owners and workers drop often. */
const HARSH: FleetConfig = { ...FLEET, offlineDuration: 60 * SECOND };
const STORMY: CrawlConfig = { ...CALM, churn: true };

/** The crawl ended on its completion signal with every reachable asset done and nothing left. */
const complete = (stats: CrawlStats): boolean =>
  stats.completedAt !== undefined && stats.assetsDone === stats.reachable &&
  stats.unfinished === 0 && stats.unackedAtDone === 0;

/** What a crawl observed, without what the machine decides: time, memory, waits and text checks. */
const observed = (stats: CrawlStats): CrawlStats => ({
  ...stats,
  seconds: 0,
  memoryBytes: 0,
  peakRss: 0,
  resultWaits: 0,
  linksSeenAhead: 0,
  loopSeconds: {},
  sampled: 0,
  mismatches: 0,
});

/** Run crawls one after another. */
const runAll = (runs: [FleetConfig, CrawlConfig][]): CrawlStats[] =>
  runs.map(([fleet, config]) => runCrawl(corpus, fleet, config));

Deno.test("without churn the crawl reaches every reachable asset once, and no orphan", () => {
  const stats = runCrawl(corpus, FLEET, CALM);
  strictEqual(complete(stats), true);
  strictEqual(stats.reachable, corpus.layout.reachable);
  strictEqual(stats.duplicateFetches, 0);
  strictEqual(stats.batchesExpired + stats.ownerChanges + stats.linkResends, 0);
  strictEqual(stats.outcomes.stored - stats.storedOther, stats.reachable, "assets stored");
  strictEqual(stats.bytesFetched > 20_000 * stats.reachable, true, `${stats.bytesFetched} bytes`);
});

Deno.test("one event per link and batched events give the same counts", () => {
  const [perLink, batched] = runAll([
    [FLEET, { ...CALM, eventMode: "perLink" }],
    [FLEET, { ...CALM, eventMode: "batched" }],
  ]);
  strictEqual(complete(perLink) && complete(batched), true);
  strictEqual(sameCounts(perLink, batched), true);
  strictEqual(perLink.bytesFetched, batched.bytesFetched);
  strictEqual(perLink.messages > 0 && perLink.events > 10 * batched.events, true);
});

Deno.test("under harsh churn every reachable asset is still crawled, at the cost of duplicates (seeds 1 to 3)", () => {
  const cases = [1, 2, 3].flatMap((seed) =>
    (["perLink", "batched"] as const).map((eventMode) => ({ seed, eventMode }))
  );
  const runs = runAll(
    cases.map(({ seed, eventMode }) => [{ ...HARSH, seed }, { ...STORMY, eventMode }]),
  );
  runs.forEach((stats, i) => {
    const name = `seed ${cases[i].seed}, ${cases[i].eventMode}`;
    strictEqual(complete(stats), true, `${name}: ${stats.assetsDone}`);
    strictEqual(stats.batchesExpired > 0, true, `${name}: batches expired`);
  });
});

Deno.test("the completion signal never comes while work is left (seeds 1 to 5, harsh churn)", () => {
  const runs = runAll([1, 2, 3, 4, 5].map((seed) => [{ ...HARSH, seed }, STORMY]));
  deepStrictEqual(
    runs.filter((stats) => stats.completedAt !== undefined && stats.unfinished > 0),
    [],
  );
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
  const rules = { ...DEFAULT_RULES, depthLimit: 4 };
  const [tight, loose] = runAll([[FLEET, { ...CALM, rules }], [FLEET, CALM]]);
  strictEqual(tight.assetsDone < tight.reachable && tight.skips.tooDeep > 0, true);
  strictEqual(2 * loose.deepestAsset <= DEFAULT_RULES.depthLimit, true, `${loose.deepestAsset}`);
});

Deno.test("trap pages inside the depth limit are stored, and their number stays bounded", () => {
  const stats = runCrawl(corpus, FLEET, CALM);
  strictEqual(stats.storedOther > 0 && stats.storedOther < 2_000, true, `${stats.storedOther}`);
});

Deno.test("the same seed gives the same crawl", () => {
  const [first, second] = runAll([[HARSH, STORMY], [HARSH, STORMY]]);
  deepStrictEqual(observed(first), observed(second));
});

Deno.test("the signal stays safe when the group polls ten times a second (seeds 1 to 3, both modes)", () => {
  // Frequent polls give a single idle report, or a link still in flight, every chance to mislead.
  const cases = [1, 2, 3].flatMap((seed) =>
    (["perLink", "batched"] as const).map((eventMode) => ({ seed, eventMode }))
  );
  const runs = runAll(cases.map(({ seed, eventMode }) => [
    { ...FLEET, seed },
    { ...CALM, eventMode, snapshotEvery: SECOND / 10 },
  ]));
  runs.forEach((stats, i) =>
    strictEqual(complete(stats), true, `seed ${cases[i].seed}, ${cases[i].eventMode}`)
  );
});

Deno.test("batched events count the duplicates one event per link does (seeds 1 and 2, harsh churn, 30%)", () => {
  // 10 nodes on one shard: full batches, so a worker that leaves has usually fetched part of one.
  const larger = createCorpus({ ...DEFAULT_CORPUS, assetCount: 50_000 });
  const duplicates = (eventMode: CrawlConfig["eventMode"]): number =>
    [1, 2].map((seed) =>
      runCrawl(larger, { ...HARSH, nodeCount: 10, seed }, { ...STORMY, shards: 1, eventMode })
    ).reduce((sum, stats) => sum + stats.duplicateFetches, 0);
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

Deno.test("by ids the crawl observes exactly what it observes by text, calm and under churn (seeds 1 to 3, both modes)", () => {
  const cases = [1, 2, 3].flatMap((seed) =>
    (["perLink", "batched"] as const).flatMap((eventMode) =>
      ([[FLEET, CALM], [HARSH, STORMY]] as const).map(([fleet, config]) => ({
        fleet: { ...fleet, seed },
        config: { ...config, eventMode },
      }))
    )
  );
  const text = runAll(cases.map(({ fleet, config }) => [fleet, config]));
  const ids = runAll(
    cases.map(({ fleet, config }) => [fleet, { ...config, work: "ids", sampleShare: 1 }]),
  );
  text.forEach((stats, i) => deepStrictEqual(observed(ids[i]), observed(stats), `case ${i}`));
  // Under churn a worker that leaves partway has fetches counted that no result stands for, so
  // only a calm crawl compares every fetch.
  strictEqual(ids.every((stats) => stats.mismatches === 0 && stats.sampled > 0), true);
  const calm = ids.filter((_, i) => !cases[i].config.churn);
  strictEqual(calm.length === 6 && calm.every((stats) => stats.sampled === stats.fetches), true);
  strictEqual(text.every((stats) => stats.sampled === 0), true, "the text path checks nothing");
});

Deno.test("the share of URLs also fetched by text follows the configuration", () => {
  const byIds: CrawlConfig = { ...CALM, work: "ids" };
  const [none, some, all] = runAll(
    [0, 0.05, 1].map((sampleShare) => [FLEET, { ...byIds, sampleShare }]),
  );
  strictEqual(none.sampled, 0);
  strictEqual(all.sampled, all.fetches);
  const share = some.sampled / some.fetches;
  strictEqual(share > 0.04 && share < 0.06, true, `${some.sampled} of ${some.fetches}`);
  strictEqual(none.mismatches + some.mismatches + all.mismatches, 0);
});

Deno.test("a crawl past its wall limit stops and says so", () => {
  const stats = runCrawl(corpus, FLEET, { ...CALM, eventMode: "perLink", wallLimit: 0 });
  deepStrictEqual([stats.stoppedBy, stats.completedAt], ["wallLimit", undefined]);
  strictEqual(stats.assetsDone < stats.reachable, true);
});

Deno.test("a crawl past its memory limit stops and says so", () => {
  // One event per link, so the crawl lasts long enough to reach a memory check.
  const stats = runCrawl(corpus, FLEET, { ...CALM, eventMode: "perLink", memoryLimit: 1 });
  deepStrictEqual([stats.stoppedBy, stats.completedAt], ["memoryLimit", undefined]);
  strictEqual(stats.peakRss > 1, true);
});
