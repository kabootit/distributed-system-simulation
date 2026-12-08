import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { mix32 } from "../../src/corpus/hash.ts";
import { DEFAULT_RULES } from "../../src/crawl/canonical.ts";
import {
  createContext,
  fetchGroup,
  idRulesFor,
  OUTCOMES,
  requestFor,
  SKIP,
  SKIP_REASONS,
} from "../../src/crawl/fetch_work.ts";
import { ASSET_CODE, codeFor, keyFrom } from "../../src/crawl/keys.ts";
import type { CrawlRules } from "../../src/crawl/types/canonical.ts";
import type { BatchUrls, FetchResult } from "../../src/crawl/types/fetch_work.ts";

const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 100_000 });

/** A batch of keys given as [number, code] pairs, all at one depth. */
function urlsOf(keys: [number, number][], depth: number): BatchUrls {
  return {
    count: keys.length,
    numbers: Uint32Array.from(keys, ([number]) => number),
    codes: Uint8Array.from(keys, ([, code]) => code),
    depths: new Uint8Array(keys.length).fill(depth),
  };
}

/** The links a result holds to deliver, as [number, code] pairs. */
function linksOf(result: FetchResult): [number, number][] {
  return Array.from(
    result.linkNumber,
    (number, i): [number, number] => [number, result.linkCode[i]],
  );
}

/** Keys without repeats. */
function distinct(keys: [number, number][]): [number, number][] {
  return [...new Map(keys.map((key) => [keyFrom(key[0], key[1]), key])).values()];
}

/**
 * Fetch every reachable asset by ids with every URL also fetched by text, then every other URL
 * those fetches lead to, one link depth after another until nothing new turns up. Returns how
 * many URLs it compared and how many disagreed.
 */
function compareAll(
  rules: CrawlRules,
  firstDepth: number,
): { sampled: number; mismatches: number } {
  const ctx = createContext(corpus, rules, "ids", 1);
  const assets = Array.from(
    { length: corpus.layout.reachable },
    (_, id): [number, number] => [id, ASSET_CODE],
  );
  const seen = new Set<number>();
  const totals = { sampled: 0, mismatches: 0 };
  // A loop: each round's URLs come from the links of the round before.
  let round = assets;
  for (let depth = firstDepth; round.length > 0; depth++) {
    const result = fetchGroup(ctx, requestFor(urlsOf(round, depth)));
    totals.sampled += result.sampled;
    totals.mismatches += result.mismatches;
    const others = linksOf(result).filter(([, code]) => code !== ASSET_CODE);
    round = distinct(others).filter(([number, code]) => {
      const key = keyFrom(number, code);
      const fresh = !seen.has(key);
      seen.add(key);
      return fresh;
    });
  }
  return totals;
}

Deno.test("the id path fetches every URL of a 100,000-asset crawl exactly as the text path does", () => {
  const { sampled, mismatches } = compareAll(DEFAULT_RULES, 1);
  strictEqual(mismatches, 0);
  strictEqual(sampled > 1.4 * corpus.layout.reachable, true, `${sampled} URLs compared`);
});

Deno.test("the two paths agree at the depth limit, where every link is too deep", () => {
  const { sampled, mismatches } = compareAll(DEFAULT_RULES, DEFAULT_RULES.depthLimit - 1);
  strictEqual(mismatches, 0);
  strictEqual(sampled > corpus.layout.reachable, true, `${sampled} URLs compared`);
});

Deno.test("the two paths agree under rules that treat asset types differently", () => {
  // Without `ref` as a tracking parameter, one noisy form of a resource's URL keeps a query.
  // With images excluded, links to images are skipped and links to other assets followed.
  const rules: CrawlRules = {
    ...DEFAULT_RULES,
    trackingParams: ["sessionid"],
    disallow: [...DEFAULT_RULES.disallow, "/a/image/", "/missing/"],
  };
  const ids = idRulesFor(corpus, rules);
  strictEqual(ids.assetsFollow || ids.variantsFollow, false);
  const { sampled, mismatches } = compareAll(rules, 1);
  strictEqual(mismatches, 0);
  strictEqual(sampled > corpus.layout.reachable, true, `${sampled} URLs compared`);
});

Deno.test("a comparison that disagrees counts as a mismatch", () => {
  // The text path given a wrong URL for every key: asset 0's page in place of each one.
  const ctx = createContext(corpus, DEFAULT_RULES, "ids", 1, {
    urlOf: () => "https://website.com/",
  });
  const result = fetchGroup(ctx, requestFor(urlsOf([[0, ASSET_CODE], [7, ASSET_CODE]], 1)));
  deepStrictEqual([result.sampled, result.mismatches], [2, 1]);
});

Deno.test("the id path refuses rules it cannot stand for", () => {
  const withRules = (rules: Partial<CrawlRules>): () => void => () =>
    void idRulesFor(corpus, { ...DEFAULT_RULES, ...rules });
  throws(withRules({ disallow: ["/p/1"] }), /exclusions: \/p\/1/, "an exclusion inside the ids");
  throws(withRules({ disallow: ["/a/image/2"] }), /exclusions/);
  throws(withRules({ disallow: [] }), /\/login/, "a dynamic page it would have to follow");
});

Deno.test("a result holds each batch's totals, and each URL's links in order", () => {
  const ctx = createContext(corpus, DEFAULT_RULES, "ids", 0);
  const resource = corpus.layout.pages;
  // Two batches: a page and a resource at depth 3, then five URLs that are not assets.
  const urls = urlsOf([
    [0, ASSET_CODE],
    [resource, ASSET_CODE],
    [5, codeFor("missing")],
    [5, codeFor("gone")],
    [5, codeFor("error")],
    [5, codeFor("redirect")],
    [5, codeFor("offDomain")],
  ], 3);
  const result = fetchGroup(ctx, { ...urls, batchEnds: Uint32Array.of(2, 7) });
  const outcomes = (batch: number): number[] =>
    OUTCOMES.map((_, outcome) => result.outcomes[OUTCOMES.length * batch + outcome]);
  const skips = (batch: number): number[] =>
    SKIP_REASONS.map((_, reason) => result.skips[SKIP_REASONS.length * batch + reason]);
  const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

  deepStrictEqual(outcomes(0), OUTCOMES.map((o) => o === "stored" ? 2 : 0));
  deepStrictEqual(
    outcomes(1),
    OUTCOMES.map((o) => ({ stored: 0, redirect: 2, notFound: 1, serverError: 1, emptyPage: 1 })[o]),
  );
  deepStrictEqual([...result.deepestAsset], [3, 0], "assets were fetched at depth 3 in batch 0");
  strictEqual(result.bytes[0] > 80 && result.bytes[1] === 0, true, `${result.bytes}`);
  deepStrictEqual([...result.storedOther], [0, 0]);

  // Batch 0: the seed page's links, each followed or skipped; the resource has none.
  strictEqual(result.linksFound[0] > 40, true, `${result.linksFound[0]} links on the seed page`);
  strictEqual(result.linkEnd[0] + sum(skips(0)), result.linksFound[0], "followed plus skipped");
  strictEqual(result.linkEnd[1], result.linkEnd[0]);
  // Batch 1: only the two redirects carry a link; one is followed, to asset 5, one leaves the site.
  deepStrictEqual([...result.linkEnd.subarray(2)].map((end) => end - result.linkEnd[1]), [
    0,
    0,
    0,
    1,
    1,
  ]);
  deepStrictEqual(linksOf(result)[result.linkEnd[4]], [5, ASSET_CODE]);
  deepStrictEqual(skips(1), SKIP_REASONS.map((_, reason) => reason === SKIP.offDomain ? 1 : 0));
  deepStrictEqual([result.links, result.seenLinks], [result.linkEnd[6], 0]);
});

Deno.test("with the frontier's seen bits, a link to an asset already seen goes out as its shard alone", () => {
  const shards = 16;
  const seen = new Uint32Array(Math.ceil(corpus.layout.assetCount / 32));
  // Assets 0 to 319 count as seen.
  seen.fill(0xffffffff, 0, 10);
  const urls = urlsOf([[0, ASSET_CODE], [1, ASSET_CODE], [5, codeFor("redirect")]], 1);
  const plain = fetchGroup(createContext(corpus, DEFAULT_RULES, "ids", 0), requestFor(urls));
  const ctx = createContext(corpus, DEFAULT_RULES, "ids", 1, { seen, shards });
  const marked = fetchGroup(ctx, requestFor(urls));

  const isSeen = ([number, code]: [number, number]): boolean => code === ASSET_CODE && number < 320;
  const all = linksOf(plain);
  deepStrictEqual(linksOf(marked), all.filter((link) => !isSeen(link)), "the rest, in order");
  deepStrictEqual(
    [...marked.seenShard],
    all.filter(isSeen).map(([number]) => mix32(number) % shards),
    "each seen link as its target's shard",
  );
  strictEqual(marked.seenLinks > 20, true, `${marked.seenLinks} links to seen assets`);
  deepStrictEqual(
    [...marked.linkEnd].map((end, u) => end + marked.seenEnd[u]),
    [...plain.linkEnd],
    "each URL follows as many links either way",
  );
  deepStrictEqual([marked.sampled, marked.mismatches], [3, 0], "the comparison sees every link");
  deepStrictEqual(
    linksOf(fetchGroup(ctx, requestFor(urls), false)),
    all,
    "asked not to look, the fetch sends every link",
  );
});
