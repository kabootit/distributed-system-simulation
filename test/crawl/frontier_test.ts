import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { canonicalUrl, createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { linksOf } from "../../src/corpus/links.ts";
import { DEFAULT_RULES, judgeLink } from "../../src/crawl/canonical.ts";
import {
  countRun,
  createDelivery,
  createFrontier,
  deliverLinks,
  deliverRun,
  finish,
  hasSeen,
  keyOf,
  lease,
  offer,
  requeue,
  SEEN_LINK,
  shardOf,
  urlOf,
} from "../../src/crawl/frontier.ts";
import { ASSET_CODE, codeFor, codeOf, numberOf, OTHER_CODE } from "../../src/crawl/keys.ts";
import type { Frontier, LeasedKeys } from "../../src/crawl/types/frontier.ts";

const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 20_000 });

/** Room for a batch of `max` keys. */
const room = (max: number): LeasedKeys => ({
  numbers: new Uint32Array(max),
  codes: new Uint8Array(max),
  depths: new Uint8Array(max),
});

/** Lease up to `max` keys of shard 0, as [number, depth] pairs. */
function leased(frontier: Frontier, max: number): [number, number][] {
  const into = room(max);
  const count = lease(frontier, 0, max, into);
  return Array.from(
    { length: count },
    (_, i): [number, number] => [into.numbers[i], into.depths[i]],
  );
}

/** Offer an asset's key. */
const offerAsset = (frontier: Frontier, id: number, depth: number): boolean =>
  offer(frontier, id, ASSET_CODE, depth);

Deno.test("an asset's canonical URL keys to its id, and back", () => {
  const frontier = createFrontier(corpus, 4);
  const ids = [0, 1, 71, corpus.layout.pages, corpus.layout.assetCount - 1];
  deepStrictEqual(ids.map((id) => keyOf(frontier, canonicalUrl(corpus, id))), ids);
  deepStrictEqual(
    ids.map((id) => urlOf(frontier, id, ASSET_CODE)),
    ids.map((id) => canonicalUrl(corpus, id)),
  );
});

Deno.test("a URL that only resembles an asset's gets a key of its own, and keeps its text", () => {
  const frontier = createFrontier(corpus, 4);
  const lookalikes = [
    "https://website.com/p/01z",
    "https://website.com/p/zzzzzz",
    "https://website.com/a/video/1z.mp4",
    "https://website.com/missing/abc",
  ];
  const keys = lookalikes.map((url) => keyOf(frontier, url));
  deepStrictEqual(
    keys.map(codeOf),
    [OTHER_CODE, OTHER_CODE, OTHER_CODE, codeFor("missing")],
    "three of no known shape, and one broken link",
  );
  strictEqual(new Set(keys).size, lookalikes.length);
  deepStrictEqual(keys.map((key) => urlOf(frontier, numberOf(key), codeOf(key))), lookalikes);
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
    const key = keyOf(frontier, url);
    return offer(frontier, numberOf(key), codeOf(key), 2) !== fresh;
  });
  strictEqual(urls.length > 5_000, true);
  deepStrictEqual(disagreements, []);
  strictEqual(frontier.others.size > 100, true, `${frontier.others.size} non-asset URLs`);
});

Deno.test("a shard leases its shallowest pending URLs first, up to the batch size", () => {
  const frontier = createFrontier(corpus, 1);
  [[10, 3], [11, 1], [12, 2], [13, 1]].forEach(([id, depth]) => offerAsset(frontier, id, depth));
  deepStrictEqual(leased(frontier, 3), [[11, 1], [13, 1], [12, 2]]);
  deepStrictEqual([frontier.pending[0], frontier.leased[0]], [1, 3]);
  deepStrictEqual(leased(frontier, 3), [[10, 3]]);
});

Deno.test("a batch carries each key's code, assets and other URLs in the order they arrived", () => {
  const frontier = createFrontier(corpus, 1);
  const missing = codeFor("missing");
  offerAsset(frontier, 40, 1);
  offer(frontier, 40, missing, 1);
  offerAsset(frontier, 41, 1);
  const into = room(8);
  strictEqual(lease(frontier, 0, 8, into), 3);
  deepStrictEqual(
    [[...into.numbers.subarray(0, 3)], [...into.codes.subarray(0, 3)]],
    [[40, 40, 41], [ASSET_CODE, missing, ASSET_CODE]],
  );
});

Deno.test("a leased URL finishes, or goes back to pending when its lease runs out", () => {
  const frontier = createFrontier(corpus, 1);
  offerAsset(frontier, 20, 1);
  offerAsset(frontier, 21, 1);
  strictEqual(leased(frontier, 2).length, 2);
  finish(frontier, 0, 1);
  requeue(frontier, 0, 21, ASSET_CODE, 1);
  strictEqual(offerAsset(frontier, 20, 1), false, "a done URL is never queued again");
  strictEqual(offerAsset(frontier, 21, 1), false, "nor one that is pending again");
  deepStrictEqual(
    [frontier.done[0], frontier.pending[0], frontier.leased[0]],
    [1, 1, 0],
  );
  strictEqual(frontier.received[0], 4);
  deepStrictEqual(leased(frontier, 2), [[21, 1]]);
});

/** The followed links of the first `pages` pages, as [number, code] pairs in page order. */
function followedLinks(frontier: Frontier, pages: number): [number, number][] {
  return Array.from({ length: pages }, (_, page) => page).flatMap((page) =>
    linksOf(corpus, page)
      .map((link) => judgeLink(link.href, canonicalUrl(corpus, page), 2, DEFAULT_RULES))
      .flatMap((verdict): [number, number][] => {
        if (!verdict.follow) return [];
        const key = keyOf(frontier, verdict.url);
        return [[numberOf(key), codeOf(key)]];
      })
  );
}

/** Everything a frontier holds that a delivery could change. */
function snapshot(frontier: Frontier): unknown[] {
  const pending = Array.from({ length: frontier.shardCount }, (_, shard) => {
    const into = room(100_000);
    const count = lease(frontier, shard, 100_000, into);
    return [...into.numbers.subarray(0, count)].map((number, i) => [
      number,
      into.codes[i],
      into.depths[i],
    ]);
  });
  return [pending, [...frontier.received], frontier.others.size, frontier.pendingPeak];
}

Deno.test("a run of links arrives exactly as its links would one at a time", () => {
  const shards = 8;
  const single = createFrontier(corpus, shards);
  const bulk = createFrontier(corpus, shards);
  const links = followedLinks(single, 200);
  const fresh = links.filter(([number, code]) => offer(single, number, code, 3)).length;

  const delivery = createDelivery(shards);
  const numbers = Uint32Array.from(links, ([number]) => number);
  const codes = Uint8Array.from(links, ([, code]) => code);
  const everyShard = new Uint8Array(shards).fill(1);
  // In runs of 29, as a page's links come.
  Array.from({ length: Math.ceil(links.length / 29) }, (_, run) => 29 * run).forEach((from) =>
    deliverRun(
      bulk,
      numbers,
      codes,
      from,
      Math.min(links.length, from + 29),
      3,
      everyShard,
      delivery,
    )
  );
  strictEqual(links.length > 5_000 && fresh > 1_000 && fresh < links.length, true, `${fresh}`);
  deepStrictEqual([delivery.delivered, delivery.fresh, delivery.kept], [links.length, fresh, []]);
  deepStrictEqual(
    delivery.touched.toSorted((a, b) => a - b),
    Array.from({ length: shards }, (_, shard) => shard),
    "every shard got a new URL",
  );
  strictEqual(links.every(([number, code]) => hasSeen(bulk, number, code)), true);
  deepStrictEqual(snapshot(bulk), snapshot(single));
});

Deno.test("a batch's links arrive one depth below their URLs, as they would one at a time", () => {
  const shards = 8;
  const single = createFrontier(corpus, shards);
  const bulk = createFrontier(corpus, shards);
  const links = followedLinks(single, 200);
  // URLs take 0, 1, 2, 5 or 30 links in turn, and sit at depths 2 to 6, in batches of 7 URLs.
  const sizes = [0, 30, 1, 0, 0, 5, 2];
  const urlCount = Math.floor(links.length / 38) * sizes.length;
  const ends = Uint32Array.from(
    { length: urlCount },
    (_, u) =>
      38 * Math.floor(u / 7) + sizes.slice(0, u % 7 + 1).reduce((sum, size) => sum + size, 0),
  );
  const depthOf = (u: number): number => 2 + (u % 5);
  const used = ends[urlCount - 1];
  const fresh = links.slice(0, used).filter(([number, code], l) => {
    const u = ends.findIndex((end) => l < end);
    return offer(single, number, code, depthOf(u) + 1);
  }).length;

  const delivery = createDelivery(shards);
  const numbers = Uint32Array.from(links, ([number]) => number);
  const codes = Uint8Array.from(links, ([, code]) => code);
  const everyShard = new Uint8Array(shards).fill(1);
  Array.from({ length: urlCount / 7 }, (_, batch) => 7 * batch).forEach((first) => {
    const depths = Uint8Array.from({ length: 7 }, (_, i) => depthOf(first + i));
    deliverLinks(bulk, numbers, codes, ends, first, 7, depths, everyShard, delivery);
  });
  strictEqual(used > 5_000 && fresh > 1_000, true, `${fresh} new of ${used}`);
  deepStrictEqual([delivery.delivered, delivery.fresh, delivery.kept], [used, fresh, []]);
  deepStrictEqual(snapshot(bulk), snapshot(single));
});

Deno.test("a link whose shard has no owner waits, and arrives on a later try", () => {
  const frontier = createFrontier(corpus, 4);
  const delivery = createDelivery(4);
  const ids = Array.from({ length: 400 }, (_, id) => id);
  const numbers = Uint32Array.from(ids);
  const codes = new Uint8Array(ids.length);
  const noOwnerFor2 = Uint8Array.of(1, 1, 0, 1);
  deliverRun(frontier, numbers, codes, 0, ids.length, 5, noOwnerFor2, delivery);
  const waiting = ids.filter((id) => shardOf(frontier, id, ASSET_CODE) === 2);
  deepStrictEqual(delivery.kept, waiting.flatMap((id) => [id, ASSET_CODE, 5]));
  deepStrictEqual(
    [delivery.delivered, delivery.fresh, frontier.received[2]],
    [ids.length - waiting.length, ids.length - waiting.length, 0],
  );
  strictEqual(waiting.some((id) => hasSeen(frontier, id, ASSET_CODE)), false);
  strictEqual(delivery.touched.includes(2), false);

  // The later try: the same links, one at a time, with every shard owned.
  const kept = delivery.kept;
  delivery.kept = [];
  const everyShard = Uint8Array.of(1, 1, 1, 1);
  const keptNumbers = Uint32Array.from(waiting, (_, i) => kept[3 * i]);
  const keptCodes = Uint8Array.from(waiting, (_, i) => kept[3 * i + 1]);
  waiting.forEach((_, i) =>
    deliverRun(frontier, keptNumbers, keptCodes, i, i + 1, kept[3 * i + 2], everyShard, delivery)
  );
  deepStrictEqual([delivery.delivered, delivery.fresh, delivery.kept], [
    ids.length,
    ids.length,
    [],
  ]);
  strictEqual(ids.every((id) => hasSeen(frontier, id, ASSET_CODE)), true);
});

Deno.test("a link to a URL already seen only adds to its shard's count of links received", () => {
  const frontier = createFrontier(corpus, 4);
  const delivery = createDelivery(4);
  const shardsOfLinks = Uint16Array.of(0, 3, 3, 2, 3, 2);
  countRun(frontier, shardsOfLinks, 1, 6, Uint8Array.of(1, 1, 0, 1), delivery);
  deepStrictEqual([...frontier.received], [0, 0, 0, 3], "from the second link on; shard 2 waits");
  deepStrictEqual([delivery.delivered, delivery.fresh, delivery.touched], [3, 0, []]);
  deepStrictEqual(delivery.kept, [2, SEEN_LINK, 0, 2, SEEN_LINK, 0]);
  deepStrictEqual([frontier.pendingNow, frontier.others.size], [0, 0], "nothing queued or added");

  // The two that waited arrive through a delivery, still as counts alone.
  const kept = delivery.kept;
  delivery.kept = [];
  const numbers = Uint32Array.of(kept[0], kept[3]);
  const codes = Uint8Array.of(kept[1], kept[4]);
  deliverRun(frontier, numbers, codes, 0, 2, 4, Uint8Array.of(1, 1, 1, 1), delivery);
  deepStrictEqual([...frontier.received], [0, 0, 2, 3]);
  deepStrictEqual([delivery.delivered, delivery.fresh, frontier.pendingNow], [5, 0, 0]);
});

Deno.test("keys spread over the shards, and the peak of pending URLs is tracked", () => {
  const frontier = createFrontier(corpus, 4);
  const counts = [0, 0, 0, 0];
  Array.from({ length: 4_000 }, (_, id) => id).forEach((id) => {
    counts[shardOf(frontier, id, ASSET_CODE)]++;
    offerAsset(frontier, id, 1);
  });
  strictEqual(counts.every((count) => count > 900 && count < 1_100), true, `${counts}`);
  lease(frontier, 0, 100, room(100));
  deepStrictEqual([frontier.pendingNow, frontier.pendingPeak], [3_900, 4_000]);
});
