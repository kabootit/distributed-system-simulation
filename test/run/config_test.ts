import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { DEFAULT_CRAWL } from "../../src/crawl/crawl.ts";
import { defaultConfig } from "../../src/model/schemas.ts";
import { differences, layer, parseSet, readArgs, resolve } from "../../src/run/config.ts";
import { DEFAULT_FLEET, SECOND } from "../../src/sim/fleet.ts";
import type { RunConfig } from "../../src/model/types/schemas.ts";

/** A layered configuration that must be valid. */
function valid(...args: Parameters<typeof layer>): RunConfig {
  const parsed = layer(...args);
  if (!parsed.ok) throw new Error(parsed.problems.join("; "));
  return parsed.config;
}

Deno.test("the defaults resolve to the three constants the engine has always run on", () => {
  const setup = resolve(defaultConfig(), "target");
  deepStrictEqual(setup.corpus, DEFAULT_CORPUS);
  deepStrictEqual(setup.fleet, DEFAULT_FLEET);
  deepStrictEqual(setup.crawl, DEFAULT_CRAWL);
  deepStrictEqual([setup.name, setup.threads, setup.fetchThreads], ["target", 3, 5]);
});

Deno.test("resolving turns seconds into virtual microseconds and feeds one seed to corpus and fleet", () => {
  const config = valid("target", {
    seed: 7,
    offlineDuration: 60,
    batchLease: 20,
    shardLease: 5,
    snapshotInterval: 0.5,
    frontierShards: 8,
    crawlBatchSize: 16,
    coordinationGroupSize: 3,
    crawlDepthLimit: 12,
    crawlDisallow: ["/private/"],
    sliceShare: 0.5,
    loopThreads: 2,
    fetchThreads: 0,
  }, []);
  const { corpus, fleet, crawl, threads, fetchThreads } = resolve(config, "x");
  deepStrictEqual([corpus.seed, fleet.seed], [7, 7]);
  strictEqual(fleet.offlineDuration, 60 * SECOND);
  deepStrictEqual(
    [crawl.batchLease, crawl.shardLease, crawl.snapshotEvery],
    [20 * SECOND, 5 * SECOND, 0.5 * SECOND],
  );
  deepStrictEqual(
    [crawl.shards, crawl.batchSize, crawl.groupSize, crawl.sampleShare],
    [8, 16, 3, 0.5],
  );
  deepStrictEqual([crawl.rules.depthLimit, crawl.rules.disallow], [12, ["/private/"]]);
  strictEqual(crawl.rules.origin, DEFAULT_CRAWL.rules.origin, "what is no variable stays");
  deepStrictEqual([threads, fetchThreads], [2, 0]);
});

Deno.test("a kind's size settings change, and its extension and content type stay", () => {
  const config = valid("target", {}, ["fileSizeDistribution.image.medianSize=20000"]);
  const { kinds } = resolve(config, "x").corpus;
  deepStrictEqual(kinds.image, { ...DEFAULT_CORPUS.kinds.image, medianSize: 20_000 });
  deepStrictEqual(kinds.page, DEFAULT_CORPUS.kinds.page);
});

Deno.test("layers win in order: the defaults, the preset, the config file, then each --set", () => {
  strictEqual(valid("target", undefined, []).assetCount, 1_000_000_000);
  strictEqual(valid("quick", undefined, []).assetCount, 1_000_000);
  strictEqual(valid("quick", { assetCount: 5_000 }, []).assetCount, 5_000);
  const config = valid("harsh-churn", { assetCount: 5_000, nodeCount: 300 }, [
    "assetCount=7000",
    "assetCount=8000",
  ]);
  deepStrictEqual(
    [config.assetCount, config.nodeCount, config.offlineDuration],
    [8_000, 300, 60],
    "the last --set, the file where no --set speaks, the preset where neither does",
  );
});

Deno.test("--set takes a number, a list, a word, and a dotted name into a nested variable", () => {
  deepStrictEqual(parseSet("nodeCount=500"), { ok: true, path: ["nodeCount"], value: 500 });
  deepStrictEqual(parseSet('crawlDisallow=["/a/","/b/"]'), {
    ok: true,
    path: ["crawlDisallow"],
    value: ["/a/", "/b/"],
  });
  deepStrictEqual(parseSet("offlineDistribution=exponential"), {
    ok: true,
    path: ["offlineDistribution"],
    value: "exponential",
  });
  deepStrictEqual(parseSet("fileSizeDistribution.page.spread=1.2").ok, true);
  deepStrictEqual(parseSet("a=b=c"), { ok: true, path: ["a"], value: "b=c" });
  ["nodeCount", "=5", "node count=5", "__proto__.x=1", "a..b=1", ""].forEach((text) =>
    strictEqual(parseSet(text).ok, false, text)
  );
});

Deno.test("a layer that is wrong fails the whole configuration, naming what is wrong", () => {
  deepStrictEqual(layer("quick", undefined, ["nodeCount"]), {
    ok: false,
    problems: ["--set nodeCount: expected name=value"],
  });
  deepStrictEqual(layer("quick", [1, 2], []), {
    ok: false,
    problems: ["the config file: one JSON object of run variables"],
  });
  deepStrictEqual(layer("quick", { chunkSize: 4096 }, []), {
    ok: false,
    problems: ["chunkSize: not built yet; it arrives with the ADR that decides it"],
  });
  const wrong = layer("quick", { offlineFraction: 2 }, ["nodeCont=3"]);
  strictEqual(wrong.ok, false);
  strictEqual(!wrong.ok && wrong.problems.length, 2, "every problem at once");
});

Deno.test("a config file cannot reach into objects it does not own", () => {
  const file = JSON.parse(
    '{"__proto__": {"polluted": 1}, "constructor": {"x": 1}, "nodeCount": 5}',
  );
  const parsed = layer("quick", file, []);
  strictEqual(parsed.ok, false);
  deepStrictEqual(!parsed.ok && parsed.problems.toSorted(), [
    "__proto__: not a run variable",
    "constructor: not a run variable",
  ]);
  strictEqual("polluted" in {}, false, "no object gained a key");
});

Deno.test("the differences from the defaults list each changed variable once", () => {
  deepStrictEqual(differences(defaultConfig()), []);
  deepStrictEqual(differences(valid("harsh-churn", undefined, ["crawlDisallow=[]"])), [
    { name: "offlineDuration", value: "60", byDefault: "14400" },
    { name: "assetCount", value: "1000000", byDefault: "1000000000" },
    { name: "crawlDisallow", value: "[]", byDefault: '["/login","/account/","/api/"]' },
  ]);
});

Deno.test("the command line gives a preset, a config file, a name and overrides", () => {
  deepStrictEqual(readArgs([]), {
    ok: true,
    args: { preset: "quick", file: undefined, name: "quick", sets: [] },
  });
  deepStrictEqual(
    readArgs([
      "--preset=target",
      "--config=configs/example.json",
      "--name=night-run-2",
      "--set",
      "nodeCount=500",
      "--set=seed=3",
    ]),
    {
      ok: true,
      args: {
        preset: "target",
        file: "configs/example.json",
        name: "night-run-2",
        sets: ["nodeCount=500", "seed=3"],
      },
    },
  );
});

Deno.test("the command line refuses what could reach outside its folders, and what it does not know", () => {
  const problems = (args: string[]): number => {
    const read = readArgs(args);
    return read.ok ? 0 : read.problems.length;
  };
  [
    ["--name=../escape"],
    ["--name=/tmp/x"],
    ["--name=Upper"],
    ["--name="],
    [`--name=${"a".repeat(42)}`],
    ["--config=../secrets.json"],
    ["--config=configs/../deno.json"],
    ["--config=/etc/hosts"],
    ["--config=configs/nested/x.json"],
    ["--config=configs/x.txt"],
    ["--preset=huge"],
    ["--assets=5"],
    ["nodeCount=5"],
  ].forEach((args) => strictEqual(problems(args), 1, args.join(" ")));
  strictEqual(problems(["--preset=huge", "--name=..", "--verbose"]), 3, "every problem at once");
});
