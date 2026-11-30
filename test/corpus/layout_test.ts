import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import {
  childrenOf,
  depthOf,
  isOrphan,
  isPage,
  layoutOf,
  ownerOf,
  parentOf,
  resourcesOf,
} from "../../src/corpus/layout.ts";
import type { CorpusConfig } from "../../src/corpus/types/config.ts";

const SMALL: CorpusConfig = { ...DEFAULT_CORPUS, assetCount: 20_000 };
const small = layoutOf(SMALL);
const full = layoutOf(DEFAULT_CORPUS);
const pages = Array.from({ length: small.pages }, (_, p) => p);

Deno.test("the ranges partition every id: pages, then resources, then orphans", () => {
  deepStrictEqual([small.pages, small.reachable, small.assetCount], [6_930, 19_800, 20_000]);
  strictEqual(isPage(small, 0) && isPage(small, small.pages - 1), true);
  strictEqual(isPage(small, small.pages), false);
  strictEqual(isOrphan(small, small.reachable - 1), false);
  strictEqual(isOrphan(small, small.reachable) && isOrphan(small, small.assetCount - 1), true);
});

Deno.test("every page but the seed has a parent that lists it as a child", () => {
  strictEqual(parentOf(small, 0), undefined);
  const wrong = pages.slice(1).filter((p) => {
    const { first, end } = childrenOf(small, parentOf(small, p)!);
    return p < first || p >= end;
  });
  deepStrictEqual(wrong, []);
});

Deno.test("the pages' resource slices cover every resource exactly once, in order", () => {
  const slices = pages.map((p) => resourcesOf(small, p));
  strictEqual(slices[0].first, small.pages);
  strictEqual(slices.at(-1)!.end, small.reachable);
  strictEqual(slices.every((s, i) => i === 0 || s.first === slices[i - 1].end), true);
});

Deno.test("ownerOf inverts resourcesOf, at small scale for every resource", () => {
  const wrong = Array.from({ length: small.reachable - small.pages }, (_, i) => small.pages + i)
    .filter((r) => {
      const { first, end } = resourcesOf(small, ownerOf(small, r));
      return r < first || r >= end;
    });
  deepStrictEqual(wrong, []);
});

Deno.test("ownerOf inverts resourcesOf at full scale, where floating-point ratios would drift", () => {
  const samples = [full.pages, full.pages + 1, full.reachable - 2, full.reachable - 1]
    .concat(Array.from({ length: 1_000 }, (_, i) => full.pages + i * 640_000 + 7));
  const wrong = samples.filter((r) => {
    const { first, end } = resourcesOf(full, ownerOf(full, r));
    return r < first || r >= end;
  });
  deepStrictEqual(wrong, []);
  strictEqual(resourcesOf(full, full.pages - 1).end, full.reachable);
});

Deno.test("depth counts backbone steps from the seed", () => {
  strictEqual(depthOf(small, 0), 0);
  strictEqual(depthOf(small, 1), 1);
  strictEqual(depthOf(small, small.fanout + 1), 2);
  strictEqual(depthOf(full, full.pages - 1), 7);
});
