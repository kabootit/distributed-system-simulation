/**
 * The crawler's rules against ground truth (ADR-0007): follow every link of a sample of pages the
 * way the crawl would, and compare what it keeps with what the link's class says it should.
 */
import { canonicalUrl } from "../corpus/assets.ts";
import { unit } from "../corpus/hash.ts";
import { depthOf } from "../corpus/layout.ts";
import { linksOf } from "../corpus/links.ts";
import { respond } from "../corpus/server.ts";
import type { Corpus } from "../corpus/types/assets.ts";
import type { Link, UrlClass } from "../corpus/types/links.ts";
import { judgeLink, judgeResponse } from "./canonical.ts";
import type { CrawlRules } from "./types/canonical.ts";
import type { LinkEnd, ScoreResult, ScoreRow } from "./types/score.ts";

/** The classes whose link stands for an asset the crawl must keep. */
const MUST_KEEP: ReadonlySet<UrlClass> = new Set<UrlClass>([
  "asset",
  "variant",
  "redirect",
  "redirectChain",
]);

/** A trap page answers like any real page, so the rules cannot skip it; the depth limit bounds it. */
const BOUNDED: ReadonlySet<UrlClass> = new Set<UrlClass>(["trap"]);

const SAMPLE_SALT = 0x73636f72;

/**
 * Follow one link as the crawl would: judge it, fetch it, and follow redirects one level deeper
 * each, until something is kept, skipped, or a redirect returns to a URL already in the chain (the
 * seen-set's job in the crawl).
 */
export function followLink(
  corpus: Corpus,
  href: string,
  base: string,
  depth: number,
  rules: CrawlRules,
): LinkEnd {
  const visited = new Set<string>();
  let verdict = judgeLink(href, base, depth, rules);
  // A loop: each step depends on the response to the last.
  for (let hop = 0; verdict.follow && !visited.has(verdict.url); hop++) {
    const url = verdict.url;
    visited.add(url);
    const response = respond(corpus, url);
    const judgment = judgeResponse(response, url, depth + hop, rules);
    if (judgment.outcome === "stored") return { kept: true, assetId: response.assetId };
    if (judgment.next === undefined) return { kept: false };
    verdict = judgment.next;
  }
  return { kept: false };
}

/** One link's outcome as the column of its class's row it counts in. */
function column(link: Link, end: LinkEnd): "kept" | "skipped" | "missed" | "wronglyKept" {
  if (MUST_KEEP.has(link.urlClass)) {
    return end.kept && end.assetId === link.target ? "kept" : "missed";
  }
  return end.kept ? "wronglyKept" : "skipped";
}

/** A row's result from its counts. */
function resultOf(row: ScoreRow): ScoreResult {
  if (row.missed === 0 && row.wronglyKept === 0) return "pass";
  return BOUNDED.has(row.urlClass) && row.missed === 0 ? "bounded" : "fail";
}

/** Score the rules over the links of `pages` pages drawn uniformly from the corpus's pages. */
export function scoreRules(corpus: Corpus, pages: number, rules: CrawlRules): ScoreRow[] {
  const { layout, config } = corpus;
  const rows = new Map<UrlClass, ScoreRow>();
  // A loop over sampled pages that fills counters: 44 links a page, each followed through the server.
  for (let i = 0; i < pages; i++) {
    const page = Math.floor(unit(config.seed, i, SAMPLE_SALT) * layout.pages);
    const base = canonicalUrl(corpus, page);
    const depth = depthOf(layout, page) + 1;
    for (const link of linksOf(corpus, page)) {
      const row = rows.get(link.urlClass) ??
        {
          urlClass: link.urlClass,
          links: 0,
          kept: 0,
          skipped: 0,
          missed: 0,
          wronglyKept: 0,
          result: "pass",
        };
      rows.set(link.urlClass, row);
      row.links++;
      row[column(link, followLink(corpus, link.href, base, depth, rules))]++;
    }
  }
  return [...rows.values()]
    .map((row): ScoreRow => ({ ...row, result: resultOf(row) }))
    .sort((a, b) => b.links - a.links);
}

/** The score as a markdown table. */
export function scoreTable(rows: ScoreRow[]): string {
  const n = (value: number): string => value.toLocaleString("en-US");
  return [
    "| URL class | Links | Kept as the right asset | Skipped | Missed | Wrongly kept | Result |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((r) =>
      `| ${r.urlClass} | ${n(r.links)} | ${n(r.kept)} | ${n(r.skipped)} | ${n(r.missed)} | ${
        n(r.wronglyKept)
      } | ${r.result === "fail" ? "**fail**" : r.result} |`
    ),
  ].join("\n");
}
