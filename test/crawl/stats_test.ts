import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { emptyStats, mergeStats } from "../../src/crawl/stats.ts";
import type { CrawlStats } from "../../src/crawl/types/crawl.ts";

Deno.test("empty counts are all zero, with the assets to reach", () => {
  const stats = emptyStats(990);
  strictEqual(stats.reachable, 990);
  const numbers = Object.entries(stats).filter(([key, value]) =>
    typeof value === "number" && key !== "reachable"
  );
  strictEqual(numbers.length > 25 && numbers.every(([, value]) => value === 0), true);
  strictEqual(Object.values(stats.outcomes).every((count) => count === 0), true);
  strictEqual(Object.values(stats.skips).every((count) => count === 0), true);
  deepStrictEqual([stats.completedAt, stats.stoppedBy, stats.loopSeconds], [
    undefined,
    undefined,
    {},
  ]);
});

Deno.test("the threads' counts add up, and the deepest asset and the memory take the largest", () => {
  const part = (scale: number): CrawlStats => ({
    ...emptyStats(990),
    assetsDone: 100 * scale,
    fetches: 150 * scale,
    linksSent: 1_000 * scale,
    shardStall: 5_000 * scale,
    events: 9 * scale,
    deepestAsset: 4 + scale,
    memoryBytes: 1e6 * scale,
    peakRss: 1e9 / scale,
    outcomes: {
      stored: 120 * scale,
      redirect: 20 * scale,
      notFound: 7,
      serverError: 2,
      emptyPage: 1,
    },
    skips: { notWeb: scale, samePage: 2, offDomain: 3, query: 4, disallowed: 5, tooDeep: 6 },
  });
  const total = mergeStats([part(1), part(2), part(3)]);
  deepStrictEqual(
    [total.assetsDone, total.fetches, total.linksSent, total.shardStall, total.events],
    [600, 900, 6_000, 30_000, 54],
  );
  deepStrictEqual([total.deepestAsset, total.memoryBytes, total.peakRss], [7, 3e6, 1e9]);
  deepStrictEqual(total.outcomes, {
    stored: 720,
    redirect: 120,
    notFound: 21,
    serverError: 6,
    emptyPage: 3,
  });
  deepStrictEqual(total.skips, {
    notWeb: 6,
    samePage: 6,
    offDomain: 9,
    query: 12,
    disallowed: 15,
    tooDeep: 18,
  });
});

Deno.test("what belongs to the whole crawl is not summed: the caller sets it", () => {
  const part: CrawlStats = {
    ...emptyStats(990),
    completedAt: 5e6,
    stoppedBy: "wallLimit",
    pendingPeak: 40,
    seconds: 2,
    loopSeconds: { events: 1 },
  };
  const total = mergeStats([part, part]);
  deepStrictEqual(
    [total.reachable, total.pendingPeak, total.seconds, total.completedAt, total.stoppedBy],
    [990, 0, 0, undefined, undefined],
  );
  deepStrictEqual(total.loopSeconds, {});
});
