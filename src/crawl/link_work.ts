/**
 * The part of a page fetch that depends on nothing but the page's id (ADR-0005): generate the
 * page's links, judge each by the crawler's rules, and find the asset each followed link names.
 * It reads no shared state and no clock, so any thread can do it for any range of pages, in any
 * order, and the counts come out the same.
 */
import { canonicalUrl, ORIGIN } from "../corpus/assets.ts";
import { linksOf } from "../corpus/links.ts";
import type { Corpus } from "../corpus/types/assets.ts";
import { judgeLink } from "./canonical.ts";
import { assetIdOf } from "./frontier.ts";
import type { CrawlRules } from "./types/canonical.ts";
import type { LinkWork } from "./types/link_work.ts";

/** The link depth the work judges at: any depth inside the limit gives the same verdicts. */
const DEPTH = 1;

/**
 * Do the link work for `count` pages: `first`, then every `step`th page after it. A step above 1
 * samples the corpus's pages evenly, interior pages and leaves in their true mix.
 */
export function linkWork(
  corpus: Corpus,
  rules: CrawlRules,
  first: number,
  count: number,
  step = 1,
): LinkWork {
  const work: LinkWork = { pages: count, links: 0, followed: 0, assetLinks: 0 };
  // A measured hot loop (ADR-0005): 44 links a page, each judged and keyed.
  for (let i = 0; i < count; i++) {
    const page = first + i * step;
    const base = canonicalUrl(corpus, page);
    for (const link of linksOf(corpus, page)) {
      work.links++;
      const verdict = judgeLink(link.href, base, DEPTH, rules);
      if (!verdict.follow) continue;
      work.followed++;
      if (assetIdOf(corpus, verdict.url.slice(ORIGIN.length)) !== undefined) work.assetLinks++;
    }
  }
  return work;
}
