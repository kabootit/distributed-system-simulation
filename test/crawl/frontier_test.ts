import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { canonicalUrl, createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { linksOf } from "../../src/corpus/links.ts";
import { DEFAULT_RULES, judgeLink } from "../../src/crawl/canonical.ts";
import {
  createFrontier,
  finish,
  isIn,
  keyOf,
  lease,
  markFetched,
  offer,
  requeue,
  shardOf,
  urlOf,
} from "../../src/crawl/frontier.ts";

const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 20_000 });
const ASSETS = corpus.layout.assetCount;

Deno.test("an asset's canonical URL keys to its id, and back", () => {
  const frontier = createFrontier(corpus, 4);
  const ids = [0, 1, 71, corpus.layout.pages, ASSETS - 1];
  deepStrictEqual(ids.map((id) => keyOf(frontier, canonicalUrl(corpus, id))), ids);
  deepStrictEqual(ids.map((id) => urlOf(frontier, id)), ids.map((id) => canonicalUrl(corpus, id)));
});

Deno.test("a URL that only resembles an asset's gets a key of its own", () => {
  const frontier = createFrontier(corpus, 4);
  const lookalikes = [
    "https://website.com/p/01z",
    "https://website.com/p/zzzzzz",
    "https://website.com/a/video/1z.mp4",
    "https://website.com/missing/abc",
  ];
  const keys = lookalikes.map((url) => keyOf(frontier, url));
  strictEqual(keys.every((key) => key >= ASSETS), true);
  strictEqual(new Set(keys).size, lookalikes.length);
  deepStrictEqual(keys.map((key) => urlOf(frontier, key)), lookalikes);
  deepStrictEqual(lookalikes.map((url) => keyOf(frontier, url)), keys, "the same key each time");
});

Deno.test("the compact seen-set decides new or seen exactly as a set of URL strings does", () => {
  const frontier = createFrontier(corpus, 4);
  const plain = new Set<string>();
  const urls = Array.from({ length: 300 }, (_, page) => page).flatMap((page) =>
    linksOf(corpus, page)
      .map((link) => judgeLink(link.href, canonicalUrl(corpus, page), 2, DEFAULT_RULES))
      .flatMap((verdict) => verdict.follow ? [verdict.url] : [])
  );
  const disagreements = urls.filter((url) => {
    const fresh = !plain.has(url);
    plain.add(url);
    return offer(frontier, keyOf(frontier, url), 2) !== fresh;
  });
  strictEqual(urls.length > 5_000, true);
  deepStrictEqual(disagreements, []);
});

Deno.test("a shard leases its shallowest pending URLs first, up to the batch size", () => {
  const frontier = createFrontier(corpus, 1);
  [[10, 3], [11, 1], [12, 2], [13, 1]].forEach(([key, depth]) => offer(frontier, key, depth));
  const keys: number[] = [];
  const depths: number[] = [];
  strictEqual(lease(frontier, 0, 3, keys, depths), 3);
  deepStrictEqual([keys, depths], [[11, 13, 12], [1, 1, 2]]);
  deepStrictEqual([frontier.shards[0].pendingCount, frontier.shards[0].leasedCount], [1, 3]);
  strictEqual(isIn(frontier, 11, "leased") && isIn(frontier, 10, "pending"), true);
});

Deno.test("a URL moves from pending to leased to done, or back to pending when its lease runs out", () => {
  const frontier = createFrontier(corpus, 1);
  offer(frontier, 20, 1);
  offer(frontier, 21, 1);
  const keys: number[] = [];
  lease(frontier, 0, 2, keys, []);
  finish(frontier, 0, 20);
  requeue(frontier, 0, 21, 1);
  strictEqual(isIn(frontier, 20, "done") && isIn(frontier, 21, "pending"), true);
  strictEqual(offer(frontier, 20, 1), false, "a done URL is never queued again");
  deepStrictEqual(
    [frontier.shards[0].done, frontier.shards[0].pendingCount, frontier.shards[0].leasedCount],
    [1, 1, 0],
  );
  strictEqual(frontier.shards[0].received, 3);
});

Deno.test("a second fetch of a URL counts as a duplicate, whatever its state", () => {
  const frontier = createFrontier(corpus, 1);
  offer(frontier, 30, 1);
  strictEqual(markFetched(frontier, 30), false);
  strictEqual(markFetched(frontier, 30), true);
  strictEqual(isIn(frontier, 30, "pending"), true, "the fetched flag leaves the state alone");
});

Deno.test("keys spread over the shards, and the peak of pending URLs is tracked", () => {
  const frontier = createFrontier(corpus, 4);
  const counts = [0, 0, 0, 0];
  Array.from({ length: 4_000 }, (_, key) => key).forEach((key) => {
    counts[shardOf(frontier, key)]++;
    offer(frontier, key, 1);
  });
  strictEqual(counts.every((count) => count > 900 && count < 1_100), true, `${counts}`);
  lease(frontier, 0, 100, [], []);
  deepStrictEqual([frontier.pendingNow, frontier.pendingPeak], [3_900, 4_000]);
});
