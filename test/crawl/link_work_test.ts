import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { canonicalUrl, createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { linksOf } from "../../src/corpus/links.ts";
import { DEFAULT_RULES, judgeLink } from "../../src/crawl/canonical.ts";
import { linkWork } from "../../src/crawl/link_work.ts";
import type { LinkWork } from "../../src/crawl/types/link_work.ts";

const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 20_000 });

/** Two works' counts added. */
const add = (a: LinkWork, b: LinkWork): LinkWork => ({
  pages: a.pages + b.pages,
  links: a.links + b.links,
  followed: a.followed + b.followed,
  assetLinks: a.assetLinks + b.assetLinks,
});

Deno.test("link work counts every link of its pages, and the ones the rules follow", () => {
  const pages = Array.from({ length: 200 }, (_, page) => page);
  const links = pages.flatMap((page) =>
    linksOf(corpus, page).map((link) =>
      judgeLink(link.href, canonicalUrl(corpus, page), 1, DEFAULT_RULES)
    )
  );
  const work = linkWork(corpus, DEFAULT_RULES, 0, 200);
  deepStrictEqual([work.pages, work.links], [200, links.length]);
  strictEqual(work.followed, links.filter((verdict) => verdict.follow).length);
  strictEqual(work.assetLinks > 0 && work.assetLinks < work.followed, true, `${work.assetLinks}`);
});

Deno.test("splitting a range of pages changes no count", () => {
  const whole = linkWork(corpus, DEFAULT_RULES, 0, 300);
  const parts = [[0, 100], [100, 50], [150, 150]]
    .map(([first, count]) => linkWork(corpus, DEFAULT_RULES, first, count))
    .reduce(add);
  deepStrictEqual(parts, whole);
});

Deno.test("a step takes every nth page from the first", () => {
  const stepped = linkWork(corpus, DEFAULT_RULES, 3, 4, 5);
  const single = [3, 8, 13, 18].map((page) => linkWork(corpus, DEFAULT_RULES, page, 1)).reduce(add);
  deepStrictEqual(stepped, single);
});
