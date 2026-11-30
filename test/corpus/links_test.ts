import { strictEqual } from "node:assert/strict";
import { createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { childrenOf, resourcesOf } from "../../src/corpus/layout.ts";
import { groupShares, linksOf, MESS_CLASSES } from "../../src/corpus/links.ts";
import type { CorpusConfig } from "../../src/corpus/types/config.ts";
import type { MessGroup } from "../../src/corpus/types/links.ts";

const SMALL: CorpusConfig = { ...DEFAULT_CORPUS, assetCount: 20_000 };
const corpus = createCorpus(SMALL);
const pages = Array.from({ length: corpus.layout.pages }, (_, p) => p);

Deno.test("a page links to all its children and its own resources", () => {
  const missing = pages.slice(0, 500).filter((p) => {
    const targets = new Set(
      linksOf(corpus, p).filter((l) => l.urlClass === "asset").map((l) => l.target),
    );
    const { first: c0, end: c1 } = childrenOf(corpus.layout, p);
    const { first: r0, end: r1 } = resourcesOf(corpus.layout, p);
    const expected = [
      ...Array.from({ length: c1 - c0 }, (_, i) => c0 + i),
      ...Array.from({ length: r1 - r0 }, (_, i) => r0 + i),
    ];
    return expected.some((id) => !targets.has(id));
  });
  strictEqual(missing.length, 0);
});

Deno.test("no link stands for an orphan, and links that stand for an asset say which", () => {
  const targetedClasses = new Set(["asset", "variant", "redirect", "redirectChain"]);
  const { targeted = [], other = [] } = Object.groupBy(
    pages.flatMap((p) => linksOf(corpus, p)),
    (l) => targetedClasses.has(l.urlClass) ? "targeted" : "other",
  );
  strictEqual(
    targeted.every((l) => l.target !== undefined && l.target < corpus.layout.reachable),
    true,
  );
  strictEqual(other.every((l) => l.target === undefined), true);
});

Deno.test("each mess group holds its configured share of out-links (seed 1, every page, 5 SE)", () => {
  const links = pages.flatMap((p) => linksOf(corpus, p));
  const shares = groupShares(corpus);
  for (const group of Object.keys(shares) as MessGroup[]) {
    const classes = new Set(MESS_CLASSES[group].map(([c]) => c));
    const share = links.filter((l) => classes.has(l.urlClass)).length / links.length;
    const tolerance = 5 * Math.sqrt(shares[group] * (1 - shares[group]) / links.length);
    strictEqual(Math.abs(share - shares[group]) <= tolerance, true, `${group}: ${share}`);
  }
});

Deno.test("cross-links favor low ids: the home page draws far more than its share", () => {
  const toHome =
    pages.flatMap((p) => linksOf(corpus, p)).filter((l) => l.urlClass === "asset" && l.target === 0)
      .length;
  // Log-uniform over 19,800 ids gives id 0 a chance of ln 2 / ln 19,801, about 7%, per cross-link.
  strictEqual(toHome > pages.length, true, `links to the home page: ${toHome}`);
});
