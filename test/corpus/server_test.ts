import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { canonicalUrl, createCorpus, ORIGIN } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { linksOf } from "../../src/corpus/links.ts";
import { respond } from "../../src/corpus/server.ts";
import type { CorpusConfig } from "../../src/corpus/types/config.ts";
import type { UrlClass } from "../../src/corpus/types/links.ts";

const SMALL: CorpusConfig = { ...DEFAULT_CORPUS, assetCount: 20_000 };
const corpus = createCorpus(SMALL);

/** Classes a ground-truth crawl follows: everything that leads to an asset. */
const FOLLOW: ReadonlySet<UrlClass> = new Set<UrlClass>([
  "asset",
  "variant",
  "redirect",
  "redirectChain",
]);

Deno.test("a breadth-first crawl through respond reaches exactly the non-orphan assets", () => {
  const seen = new Set<string>([`${ORIGIN}/`]);
  const reached = new Set<number>();
  const queue = [`${ORIGIN}/`];
  // A loop: the queue grows as pages yield links, so a work list is the clear form.
  while (queue.length > 0) {
    const url = queue.shift()!;
    const response = respond(corpus, url);
    if (response.assetId !== undefined) reached.add(response.assetId);
    const next = response.location !== undefined
      ? [response.location]
      : response.links.filter((l) => FOLLOW.has(l.urlClass)).map((l) => new URL(l.href, url).href);
    for (const href of next) {
      if (!seen.has(href)) {
        seen.add(href);
        queue.push(href);
      }
    }
  }
  strictEqual(reached.size, corpus.layout.reachable);
  strictEqual([...reached].every((id) => id < corpus.layout.reachable), true);
});

Deno.test("every emitted link answers as its ground-truth class says", () => {
  const pages = Array.from({ length: 300 }, (_, i) => i * 23);
  const wrong = pages.flatMap((p) => {
    const base = canonicalUrl(corpus, p);
    return linksOf(corpus, p).filter((link) => {
      const answer = respond(
        corpus,
        link.href.startsWith("#") ? base : new URL(link.href, base).href,
      );
      // A relative or protocol-relative variant resolves to the canonical URL itself.
      const expected = link.urlClass === "variant"
        ? ["variant", "asset"]
        : link.urlClass === "scheme" && link.href.startsWith("#")
        ? ["asset"]
        : [link.urlClass];
      const sameAsset = link.target === undefined || answer.assetId === undefined ||
        answer.assetId === link.target;
      return !expected.includes(answer.urlClass) || !sameAsset;
    }).map((l) => `${p}: ${l.href} (${l.urlClass})`);
  });
  deepStrictEqual(wrong, []);
});

Deno.test("a trap never ends, three links at a time", () => {
  const seen = new Set<string>();
  let url = `${ORIGIN}/calendar/2010-6`;
  for (let step = 0; step < 1_000; step++) {
    const response = respond(corpus, url);
    strictEqual(response.urlClass, "trap");
    strictEqual(response.links.length, 3);
    seen.add(url);
    url = new URL(response.links[2].href, url).href;
  }
  strictEqual(seen.size, 1_000, "every step reached a new trap page");
});

Deno.test("a redirect chain ends at its asset, and a loop comes back to its start", () => {
  const target = corpus.layout.pages + 9;
  let url = `${ORIGIN}/rc/4/${target.toString(36)}`;
  for (let hop = 0; hop < 4; hop++) url = respond(corpus, url).location!;
  strictEqual(url, canonicalUrl(corpus, target));
  strictEqual(respond(corpus, url).assetId, target);
  const start = `${ORIGIN}/rl/abc/0`;
  let loop = start;
  for (let hop = 0; hop < 3; hop++) loop = respond(corpus, loop).location!;
  strictEqual(loop, start);
});

Deno.test("other hosts, other schemes and unknown paths are not assets", () => {
  strictEqual(respond(corpus, "https://ext-1.example/x").urlClass, "external");
  strictEqual(respond(corpus, "https://cdn.website.com/x").urlClass, "external");
  strictEqual(respond(corpus, "mailto:contact@example.com").urlClass, "scheme");
  strictEqual(respond(corpus, `${ORIGIN}/nowhere`).status, 404);
  strictEqual(respond(corpus, `${ORIGIN}/p/${corpus.layout.pages.toString(36)}`).status, 404);
  const orphan = corpus.layout.reachable + 3;
  strictEqual(
    respond(corpus, canonicalUrl(corpus, orphan)).assetId,
    orphan,
    "an orphan is served if asked for by URL",
  );
});

Deno.test("an asset reached by a noisy URL is a variant with the same content", () => {
  const page = 37;
  const canonical = respond(corpus, canonicalUrl(corpus, page));
  const noisy = respond(
    corpus,
    `${
      canonicalUrl(corpus, page).toUpperCase().replace("HTTPS://WEBSITE.COM", ORIGIN)
    }/?utm_source=x`,
  );
  deepStrictEqual([canonical.urlClass, noisy.urlClass], ["asset", "variant"]);
  deepStrictEqual([noisy.assetId, noisy.contentId, noisy.size], [
    page,
    canonical.contentId,
    canonical.size,
  ]);
});
