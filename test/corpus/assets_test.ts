import { deepStrictEqual, strictEqual } from "node:assert/strict";
import {
  assetAt,
  canonicalPath,
  canonicalUrl,
  contentIdOf,
  createCorpus,
  kindOf,
} from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import type { CorpusConfig } from "../../src/corpus/types/config.ts";

const SMALL: CorpusConfig = { ...DEFAULT_CORPUS, assetCount: 20_000 };
const corpus = createCorpus(SMALL);
const ids = Array.from({ length: SMALL.assetCount }, (_, id) => id);

Deno.test("an asset is the same every time it is asked for", () => {
  deepStrictEqual(assetAt(corpus, 12_345), assetAt(createCorpus(SMALL), 12_345));
});

Deno.test("sizes stay within the configured range", () => {
  const sizes = ids.map((id) => assetAt(corpus, id).size);
  strictEqual(sizes.every((s) => s >= SMALL.fileSizeMin && s <= SMALL.fileSizeMax), true);
});

Deno.test("pages are pages and keep their own content", () => {
  const pages = ids.slice(0, corpus.layout.pages);
  strictEqual(
    pages.every((id) => kindOf(corpus, id) === "page" && contentIdOf(corpus, id) === id),
    true,
  );
  strictEqual(ids.slice(corpus.layout.pages).some((id) => kindOf(corpus, id) === "page"), false);
});

Deno.test("a duplicate's content id is shared, above the asset ids, and its size agrees", () => {
  const duplicates = ids.filter((id) => contentIdOf(corpus, id) !== id);
  strictEqual(duplicates.length > 0, true);
  strictEqual(duplicates.every((id) => contentIdOf(corpus, id) >= SMALL.assetCount), true);
  const byContent = Map.groupBy(duplicates.map((id) => assetAt(corpus, id)), (a) => a.contentId);
  const shared = [...byContent.values()].filter((group) => group.length > 1);
  strictEqual(shared.length > 0, true, "some content appears at more than one URL");
  strictEqual(
    shared.every((g) => g.every((a) => a.size === g[0].size && a.kind === g[0].kind)),
    true,
  );
});

Deno.test("canonical URLs: the seed at the root, pages under /p/, the rest under /a/<kind>/", () => {
  strictEqual(canonicalUrl(corpus, 0), "https://website.com/");
  strictEqual(canonicalPath(corpus, 36), "/p/10");
  const resource = corpus.layout.pages + 5;
  const kind = kindOf(corpus, resource);
  strictEqual(
    canonicalPath(corpus, resource),
    `/a/${kind}/${resource.toString(36)}.${SMALL.kinds[kind].extension}`,
  );
});

Deno.test("a mismatched content type differs from the kind's own", () => {
  const mismatched = ids.map((id) => assetAt(corpus, id)).filter((a) => a.typeMismatch);
  strictEqual(mismatched.length > 0, true);
  strictEqual(mismatched.every((a) => a.contentType !== SMALL.kinds[a.kind].contentType), true);
});
