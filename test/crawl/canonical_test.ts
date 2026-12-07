import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { canonicalUrl, createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { linksOf } from "../../src/corpus/links.ts";
import { respond } from "../../src/corpus/server.ts";
import { DEFAULT_RULES, judgeLink, judgeResponse } from "../../src/crawl/canonical.ts";
import type { CrawlRules, Verdict } from "../../src/crawl/types/canonical.ts";

const BASE = "https://website.com/p/abc";
const judge = (href: string, depth = 1, rules: CrawlRules = DEFAULT_RULES): Verdict =>
  judgeLink(href, BASE, depth, rules);
const follow = (path: string): Verdict => ({ follow: true, url: `https://website.com${path}` });
const skip = (reason: string): unknown => ({ follow: false, reason });

Deno.test("a canonical root-relative link is followed as it stands", () => {
  deepStrictEqual(judge("/p/1z"), follow("/p/1z"));
  deepStrictEqual(judge("/a/image/k3.jpg"), follow("/a/image/k3.jpg"));
  deepStrictEqual(judge("/"), follow("/"));
});

Deno.test("noisy forms of a URL canonicalize to one URL", () => {
  const forms = [
    "/p/1z?utm_source=newsletter&utm_medium=email",
    "/p/1z?sessionid=x9",
    "/P/1Z",
    "/p/1z/",
    "../p/1z",
    "//website.com/p/1z",
    "http://website.com/p/1z#section",
    "/p/1z?ref=a&utm_source=feed",
  ];
  forms.forEach((href) => deepStrictEqual(judge(href), follow("/p/1z"), href));
  deepStrictEqual(judge("/?utm_campaign=home"), follow("/"));
});

Deno.test("links that are not web pages, or not this site's, are skipped before any fetch", () => {
  ["mailto:contact@example.com", "tel:+15550100", "javascript:void(0)", "data:text/plain,hi"]
    .forEach((href) => deepStrictEqual(judge(href), skip("notWeb"), href));
  deepStrictEqual(judge("#top"), skip("samePage"));
  deepStrictEqual(judge("https://ext-3.example/x"), skip("offDomain"));
  deepStrictEqual(judge("https://cdn.website.com/x"), skip("offDomain"));
});

Deno.test("query strings a static mirror cannot serve, and disallowed paths, are skipped", () => {
  deepStrictEqual(judge("/search?q=abc"), skip("query"));
  deepStrictEqual(judge("/form?id=7&utm_source=x"), skip("query"));
  deepStrictEqual(judge("/login"), skip("disallowed"));
  deepStrictEqual(judge("/account/abc"), skip("disallowed"));
  deepStrictEqual(judge("/API/v1/items/9"), skip("disallowed"));
});

Deno.test("a link past the depth limit is skipped, one at the limit followed", () => {
  deepStrictEqual(judge("/p/1z", DEFAULT_RULES.depthLimit), follow("/p/1z"));
  deepStrictEqual(judge("/p/1z", DEFAULT_RULES.depthLimit + 1), skip("tooDeep"));
  deepStrictEqual(judge("/p/1z?ref=a", DEFAULT_RULES.depthLimit + 1), skip("tooDeep"));
});

Deno.test("the shortcut for canonical links agrees with full parsing on a page's real links", () => {
  const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 20_000 });
  // The same href with a fragment takes the parser's path and must reach the same verdict.
  const differing = [0, 7, 400, 3_000].flatMap((page) =>
    linksOf(corpus, page).filter((link) => {
      const direct = judgeLink(link.href, canonicalUrl(corpus, page), 2, DEFAULT_RULES);
      const parsed = judgeLink(`${link.href}#x`, canonicalUrl(corpus, page), 2, DEFAULT_RULES);
      return link.href.startsWith("/") && !link.href.startsWith("//") && direct.follow &&
        JSON.stringify(direct) !== JSON.stringify(parsed);
    })
  );
  deepStrictEqual(differing, []);
});

Deno.test("a response is stored, a redirect, missing, an error or an empty page", () => {
  const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 20_000 });
  const outcome = (path: string): string => {
    const url = `https://website.com${path}`;
    return judgeResponse(respond(corpus, url), url, 2, DEFAULT_RULES).outcome;
  };
  strictEqual(outcome("/p/1z"), "stored");
  strictEqual(outcome("/calendar/2001-5"), "stored");
  strictEqual(outcome("/missing/abc"), "notFound");
  strictEqual(outcome("/gone/abc"), "emptyPage");
  strictEqual(outcome("/error/abc"), "serverError");
  strictEqual(outcome("/r/1z"), "redirect");
});

Deno.test("a redirect's target is judged one level deeper, and off-domain targets are skipped", () => {
  const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 20_000 });
  const next = (path: string, depth: number): Verdict | undefined => {
    const url = `https://website.com${path}`;
    return judgeResponse(respond(corpus, url), url, depth, DEFAULT_RULES).next;
  };
  deepStrictEqual(next("/r/1z", 2), follow("/p/1z"));
  deepStrictEqual(next("/rc/3/1z", 2), follow("/rc/2/1z"));
  deepStrictEqual(next("/ro/abc", 2), skip("offDomain"));
  deepStrictEqual(next("/r/1z", DEFAULT_RULES.depthLimit), skip("tooDeep"));
});
