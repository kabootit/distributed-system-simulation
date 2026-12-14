import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { DEFAULT_CRAWL } from "../../src/crawl/crawl.ts";
import {
  defaultConfig,
  METRIC_IDS,
  metricSchema,
  NOT_BUILT,
  parseConfig,
  resultsSchema,
  runConfigSchema,
} from "../../src/model/schemas.ts";
import { DEFAULT_FLEET } from "../../src/sim/fleet.ts";
import type { Metric } from "../../src/model/types/schemas.ts";

/** The problems a configuration has, or none. */
const problemsOf = (input: unknown): string[] => {
  const parsed = parseConfig(input);
  return parsed.ok ? [] : parsed.problems;
};

Deno.test("an empty configuration is every default, taken from the constants the code uses", () => {
  const config = defaultConfig();
  deepStrictEqual(
    [config.nodeCount, config.offlineFraction, config.offlineDistribution, config.fleetStorage],
    [
      DEFAULT_FLEET.nodeCount,
      DEFAULT_FLEET.offlineFraction,
      DEFAULT_FLEET.offlineDistribution,
      DEFAULT_FLEET.fleetStorage,
    ],
  );
  deepStrictEqual(
    [config.assetCount, config.pageFanout, config.orphanShare, config.seed],
    [DEFAULT_CORPUS.assetCount, DEFAULT_CORPUS.pageFanout, DEFAULT_CORPUS.orphanShare, 1],
  );
  deepStrictEqual(
    [config.frontierShards, config.crawlBatchSize, config.sliceShare],
    [DEFAULT_CRAWL.shards, DEFAULT_CRAWL.batchSize, DEFAULT_CRAWL.sampleShare],
  );
  deepStrictEqual(config.fileSizeDistribution.video, { share: 0.001, medianSize: 1e7, spread: 1 });
  deepStrictEqual(parseConfig({}), { ok: true, config });
});

Deno.test("a config file states durations in seconds", () => {
  const config = defaultConfig();
  deepStrictEqual(
    [config.offlineDuration, config.batchLease, config.shardLease, config.snapshotInterval],
    [4 * 3_600, 60, 30, 10],
  );
});

Deno.test("a value out of its range is refused, and the problem names the variable", () => {
  const bad: [string, unknown][] = [
    ["nodeCount", 0],
    ["nodeCount", 1.5],
    ["offlineFraction", 0],
    ["offlineFraction", 0.95],
    ["offlineDuration", 0],
    ["offlineDistribution", "normal"],
    ["offlineSpread", 5],
    ["returnEmptyShare", -0.1],
    ["fleetStorage", 10],
    ["assetCount", 999],
    ["assetCount", 3e9],
    ["assetCount", "many"],
    ["orphanShare", 0.6],
    ["pageFanout", 1],
    ["frontierShards", 65_536],
    ["crawlBatchSize", 513],
    ["batchLease", 0],
    ["coordinationGroupSize", 0],
    ["crawlDepthLimit", 255],
    ["crawlDisallow", ["no-slash"]],
    ["crawlDisallow", "/login"],
    ["seed", -1],
    ["sliceShare", 1.5],
    ["loopThreads", 0],
    ["fetchThreads", 65],
  ];
  bad.forEach(([name, value]) => {
    const problems = problemsOf({ [name]: value });
    strictEqual(problems.length, 1, `${name} = ${JSON.stringify(value)}`);
    strictEqual(problems[0].startsWith(`${name}`), true, problems[0]);
  });
});

Deno.test("the edges of a range are inside it", () => {
  const edges = {
    nodeCount: 1,
    offlineFraction: 0.9,
    assetCount: 2_000_000_000,
    frontierShards: 65_535,
    crawlBatchSize: 512,
    crawlDepthLimit: 254,
    sliceShare: 0,
    fetchThreads: 0,
  };
  deepStrictEqual(problemsOf(edges), []);
});

Deno.test("an unknown variable is refused, and one not built yet says so", () => {
  deepStrictEqual(problemsOf({ nodeCont: 5 }), ["nodeCont: not a run variable"]);
  NOT_BUILT.forEach((name) =>
    deepStrictEqual(problemsOf({ [name]: 3 }), [
      `${name}: not built yet; it arrives with the ADR that decides it`,
    ])
  );
  strictEqual(NOT_BUILT.some((name) => name in runConfigSchema.shape), false);
  deepStrictEqual(
    problemsOf({ fileSizeDistribution: { page: { share: 1, extension: "x" } } })
      .length > 0,
    true,
  );
});

Deno.test("variables that depend on each other are checked together", () => {
  strictEqual(
    problemsOf({ fileSizeMin: 500, fileSizeMax: 400 })[0].startsWith("fileSizeMin"),
    true,
  );
  const shares = { ...defaultConfig().fileSizeDistribution };
  const lopsided = { ...shares, page: { ...shares.page, share: 0.5 } };
  strictEqual(
    problemsOf({ fileSizeDistribution: lopsided })[0],
    "fileSizeDistribution: the five shares must add up to 1",
  );
  strictEqual(
    problemsOf({ externalLinkShare: 0.5, noisyUrlShare: 0.4 })[0].startsWith("externalLinkShare"),
    true,
  );
  deepStrictEqual(problemsOf("assetCount=5"), [
    "the configuration: Invalid input: expected object, received string",
  ]);
});

const METRIC: Metric = {
  id: "crawlCompleteness",
  label: "Crawl completeness",
  value: 1,
  unit: "share",
  goal: "every reachable asset: 1",
  verdict: "pass",
  technique: "a crawl",
  validation: "ground truth",
  estimate: null,
  estimateNote: "",
};

Deno.test("a metric must carry its technique and its validation", () => {
  strictEqual(metricSchema.safeParse(METRIC).success, true);
  strictEqual(metricSchema.safeParse({ ...METRIC, validation: "" }).success, false);
  strictEqual(metricSchema.safeParse({ ...METRIC, technique: "" }).success, false);
  strictEqual(metricSchema.safeParse({ ...METRIC, verdict: "maybe" }).success, false);
  strictEqual(metricSchema.safeParse({ ...METRIC, id: "speed" }).success, false);
  strictEqual(metricSchema.safeParse({ ...METRIC, note: "extra" }).success, false);
  strictEqual(METRIC_IDS.length, 10);
});

Deno.test("results with a missing part, or an extra one, are refused", () => {
  const results = {
    name: "quick",
    startedAt: "2026-12-07T21:00:00.000Z",
    platform: { os: "darwin", arch: "aarch64", deno: "2.9.8" },
    pass: true,
    metrics: [METRIC],
    crawl: {
      reachable: 990,
      assetsDone: 990,
      unfinished: 0,
      fetches: 1_400,
      duplicateFetches: 0,
      storedOther: 3,
      otherUrls: 400,
      deepestAsset: 5,
      batches: 30,
      batchesExpired: 0,
      ownerChanges: 0,
      groupRetries: 0,
      linksSent: 9_000,
      linksReceived: 9_001,
      sampled: 14,
      mismatches: 0,
      bytesFetched: 8e7,
      completedAtSeconds: 40,
      stoppedBy: null,
    },
    limits: { wallSeconds: 600, memoryBytes: 16e9 },
    cost: {
      wallSeconds: 2,
      peakRssBytes: 1e9,
      events: 500,
      linksSeenAhead: 7_000,
      fetchThreadWaits: 0,
    },
  };
  strictEqual(resultsSchema.safeParse(results).success, true);
  deepStrictEqual(resultsSchema.parse(JSON.parse(JSON.stringify(results))), results);
  const { cost: _cost, ...noCost } = results;
  strictEqual(resultsSchema.safeParse(noCost).success, false);
  strictEqual(resultsSchema.safeParse({ ...results, host: "a machine's name" }).success, false);
  strictEqual(resultsSchema.safeParse({ ...results, name: "../escape" }).success, false);
  strictEqual(resultsSchema.safeParse({ ...results, startedAt: "yesterday" }).success, false);
});
