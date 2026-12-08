import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { childrenOf, resourcesOf } from "../../src/corpus/layout.ts";
import {
  CLASS_CODE,
  createDraws,
  drawLinks,
  groupShares,
  linksOf,
  MESS_CLASSES,
  URL_CLASSES,
} from "../../src/corpus/links.ts";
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

/** FNV-1a over a text's characters, carried on from `hash`. */
function fnv(hash: number, text: string): number {
  // A loop: a running hash, each step from the last.
  let h = hash;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** A checksum of every link of the given pages: href, class and target. */
function linksChecksum(of: typeof corpus, ids: number[]): number {
  return ids.reduce((h, page) => fnv(h, JSON.stringify(linksOf(of, page))), 0x811c9dc5);
}

Deno.test("linksOf gives the links it gave before drawLinks: checksums taken before the split", () => {
  strictEqual(linksChecksum(corpus, pages), 2_899_166_057);
  const full = createCorpus(DEFAULT_CORPUS);
  const step = Math.floor(full.layout.pages / 1_000);
  const sample = Array.from({ length: 1_000 }, (_, i) => i * step);
  strictEqual(linksChecksum(full, sample), 2_045_196_938);
});

Deno.test("drawLinks gives each link's class and target as linksOf labels them, in order", () => {
  const draws = createDraws(1);
  const differing = pages.slice(0, 1_000).filter((page) => {
    const links = linksOf(corpus, page);
    const count = drawLinks(corpus, page, draws);
    return count !== links.length ||
      links.some((link, i) =>
        URL_CLASSES[draws.classCode[i]] !== link.urlClass ||
        (link.target !== undefined && link.target !== draws.target[i])
      );
  });
  deepStrictEqual(differing, []);
});

Deno.test("every class has a code of its own, and the codes count up from 0", () => {
  deepStrictEqual(
    URL_CLASSES.map((urlClass) => CLASS_CODE[urlClass]),
    URL_CLASSES.map((_, i) => i),
  );
});
