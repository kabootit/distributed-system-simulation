import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { canonicalPath, canonicalUrl, createCorpus, ORIGIN } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { linksOf } from "../../src/corpus/links.ts";
import { DEFAULT_RULES, judgeLink } from "../../src/crawl/canonical.ts";
import {
  ASSET_CODE,
  codeFor,
  codeOf,
  keyFrom,
  keyOfPath,
  keyOfUrl,
  numberOf,
  pathOfKey,
  shardOfKey,
} from "../../src/crawl/keys.ts";

const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 20_000 });

/** The path a key writes back. */
const pathOf = (key: number): string | undefined => pathOfKey(corpus, numberOf(key), codeOf(key));

Deno.test("an asset's canonical URL keys to its id under code 0, and back", () => {
  const ids = [0, 1, 71, corpus.layout.pages, corpus.layout.assetCount - 1];
  deepStrictEqual(ids.map((id) => keyOfUrl(corpus, canonicalUrl(corpus, id))), ids);
  deepStrictEqual(ids.map((id) => codeOf(id)), ids.map(() => ASSET_CODE));
  deepStrictEqual(ids.map(pathOf), ids.map((id) => canonicalPath(corpus, id)));
});

Deno.test("every URL the crawl follows from 500 pages has a key that writes the same URL back", () => {
  const urls = Array.from({ length: 500 }, (_, page) => page).flatMap((page) =>
    linksOf(corpus, page)
      .map((link) => judgeLink(link.href, canonicalUrl(corpus, page), 2, DEFAULT_RULES))
      .flatMap((verdict) => verdict.follow ? [verdict.url] : [])
  );
  const distinct = [...new Set(urls)];
  const keys = distinct.map((url) => keyOfUrl(corpus, url));
  strictEqual(distinct.length > 5_000, true);
  deepStrictEqual(keys.filter((key) => key === undefined), []);
  deepStrictEqual(keys.map((key) => ORIGIN + pathOf(key!)), distinct);
  strictEqual(new Set(keys).size, distinct.length, "two URLs never share a key");
});

Deno.test("each shape website.com emits has its own code, and a number from its path", () => {
  const cases: [string, number, number][] = [
    ["/missing/abc", parseInt("abc", 36), codeFor("missing")],
    ["/gone/abc", parseInt("abc", 36), codeFor("gone")],
    ["/error/abc", parseInt("abc", 36), codeFor("error")],
    ["/r/1z", 71, codeFor("redirect")],
    ["/ro/1z", 71, codeFor("offDomain")],
    ["/rc/3/1z", 71, codeFor("chain", 3)],
    ["/rl/1z/2", 71, codeFor("loop", 2)],
    ["/calendar/2000-1", (2000 + 100_000) * 12, codeFor("calendar")],
    ["/calendar/-1-12", (-1 + 100_000) * 12 + 11, codeFor("calendar")],
  ];
  deepStrictEqual(
    cases.map(([path]) => keyOfPath(corpus, path)),
    cases.map(([, number, code]) => keyFrom(number, code)),
  );
  deepStrictEqual(cases.map(([path]) => pathOf(keyOfPath(corpus, path)!)), cases.map(([p]) => p));
});

Deno.test("a path that only resembles a known shape gets no key", () => {
  const lookalikes = [
    "/p/01z",
    "/p/zzzzzz",
    "/a/video/1z.mp4",
    "/missing/0abc",
    "/missing/zzzzzzzzzz",
    "/missing/ABC",
    "/rc/9/1z",
    "/rc/03/1z",
    "/rl/1z/8",
    "/calendar/2000-13",
    "/calendar/2000-01",
    "/calendar/-0-1",
    "/login",
    "/unknown/1z",
  ];
  deepStrictEqual(lookalikes.filter((path) => keyOfPath(corpus, path) !== undefined), []);
  strictEqual(keyOfUrl(corpus, "https://other.example/p/1"), undefined, "another origin");
});

Deno.test("keys of every shape spread over the shards", () => {
  const counts = [0, 0, 0, 0];
  const codes = [ASSET_CODE, codeFor("missing"), codeFor("chain", 2), codeFor("calendar")];
  codes.forEach((code) =>
    Array.from({ length: 4_000 }, (_, n) => n).forEach((n) => counts[shardOfKey(n, code, 4)]++)
  );
  strictEqual(counts.every((count) => count > 3_700 && count < 4_300), true, `${counts}`);
  const sameNumber = codes.map((code) => shardOfKey(12_345, code, 1_024));
  strictEqual(new Set(sameNumber).size > 1, true, "a number's shard depends on its code");
});
