import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { DEFAULT_RULES } from "../../src/crawl/canonical.ts";
import { followLink, scoreRules, scoreTable } from "../../src/crawl/score.ts";
import type { CrawlRules } from "../../src/crawl/types/canonical.ts";

const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 20_000 });
const BASE = "https://website.com/p/abc";

Deno.test("the rules keep or skip every class as ground truth asks (seed 1, 300 pages)", () => {
  const rows = scoreRules(corpus, 300, DEFAULT_RULES);
  strictEqual(rows.length, 13, "every URL class appears");
  deepStrictEqual(rows.filter((r) => r.result === "fail"), []);
  deepStrictEqual(rows.filter((r) => r.result === "bounded").map((r) => r.urlClass), ["trap"]);
  strictEqual(rows.every((r) => r.kept + r.skipped + r.missed + r.wronglyKept === r.links), true);
});

Deno.test("the score catches a broken rule: without tracking parameters, variants go missing", () => {
  const broken: CrawlRules = { ...DEFAULT_RULES, trackingParams: [], trackingPrefixes: [] };
  const variant = scoreRules(corpus, 300, broken).find((r) => r.urlClass === "variant")!;
  strictEqual(variant.result, "fail");
  strictEqual(variant.missed > 0, true);
});

Deno.test("without the exclusion list, dynamic pages are fetched and still not kept", () => {
  // The corpus gives a dynamic page no content and no links, so the empty-page rule drops it. A
  // real one has content; the exclusion list is what skips it, and before any fetch.
  const open: CrawlRules = { ...DEFAULT_RULES, disallow: [] };
  const dynamic = scoreRules(corpus, 300, open).find((r) => r.urlClass === "dynamic")!;
  strictEqual(dynamic.result, "pass");
});

Deno.test("following a link ends at the asset behind redirects and chains", () => {
  deepStrictEqual(followLink(corpus, "/r/1z", BASE, 2, DEFAULT_RULES), { kept: true, assetId: 71 });
  deepStrictEqual(followLink(corpus, "/rc/4/1z", BASE, 2, DEFAULT_RULES), {
    kept: true,
    assetId: 71,
  });
});

Deno.test("a redirect loop and an off-domain redirect end with nothing kept", () => {
  deepStrictEqual(followLink(corpus, "/rl/abc/0", BASE, 2, DEFAULT_RULES), { kept: false });
  deepStrictEqual(followLink(corpus, "/ro/abc", BASE, 2, DEFAULT_RULES), { kept: false });
});

Deno.test("a chain longer than the depth left ends with nothing kept", () => {
  const rules: CrawlRules = { ...DEFAULT_RULES, depthLimit: 4 };
  deepStrictEqual(followLink(corpus, "/rc/5/1z", BASE, 2, rules), { kept: false });
  deepStrictEqual(followLink(corpus, "/rc/2/1z", BASE, 2, rules), { kept: true, assetId: 71 });
});

Deno.test("the score table has a row per class", () => {
  strictEqual(scoreTable(scoreRules(corpus, 300, DEFAULT_RULES)).split("\n").length, 15);
});
