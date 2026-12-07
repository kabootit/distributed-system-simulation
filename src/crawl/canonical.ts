/**
 * The crawler's rules (ADR-0007): which links to follow, under which canonical URL, and what a
 * response means. Every rule judges from the link and the response alone, never from the corpus's
 * ground-truth class; `src/crawl/score.ts` uses that class to score the rules.
 */
import { ORIGIN } from "../corpus/assets.ts";
import type { CorpusResponse } from "../corpus/types/server.ts";
import type { CrawlRules, Judgment, SkipReason, Verdict } from "./types/canonical.ts";

/** ADR-0007's defaults, each unvalidated against a real site. */
export const DEFAULT_RULES: CrawlRules = {
  origin: ORIGIN,
  trackingParams: ["sessionid", "ref"],
  trackingPrefixes: ["utm_"],
  disallow: ["/login", "/account/", "/api/"],
  depthLimit: 32,
};

/** A root-relative path that is already canonical: lowercase, no query, fragment or dot segment. */
const CANONICAL_PATH = /^\/(?:[a-z0-9]+(?:[\/.][a-z0-9]+)*)?$/;

const skip = (reason: SkipReason): Verdict => ({ follow: false, reason });

/** The last checks, on a canonical path: the operator's exclusions, then the depth limit. */
function inScope(path: string, depth: number, rules: CrawlRules): Verdict {
  if (rules.disallow.some((prefix) => path.startsWith(prefix))) return skip("disallowed");
  if (depth > rules.depthLimit) return skip("tooDeep");
  return { follow: true, url: rules.origin + path };
}

/** Whether a query parameter is one the rules drop. */
function isTracking(name: string, rules: CrawlRules): boolean {
  return rules.trackingParams.includes(name) ||
    rules.trackingPrefixes.some((prefix) => name.startsWith(prefix));
}

/**
 * Judge a link found on the page at `base`, at link depth `depth`. A followed link comes back as
 * its canonical URL: resolved against the page, on the one origin, its path lowercased and without
 * a trailing slash, its fragment and tracking parameters gone. Most of a site's own links are
 * canonical already and take the first branch, which skips the URL parser.
 */
export function judgeLink(href: string, base: string, depth: number, rules: CrawlRules): Verdict {
  if (CANONICAL_PATH.test(href)) return inScope(href, depth, rules);
  if (href.startsWith("#")) return skip("samePage");
  if (!URL.canParse(href, base)) return skip("notWeb");
  const url = new URL(href, base);
  if (url.protocol !== "https:" && url.protocol !== "http:") return skip("notWeb");
  if (`https://${url.host}` !== rules.origin) return skip("offDomain");
  if ([...url.searchParams.keys()].some((name) => !isTracking(name, rules))) return skip("query");
  const lower = url.pathname.toLowerCase();
  const path = lower.length > 1 && lower.endsWith("/") ? lower.slice(0, -1) : lower;
  return inScope(path, depth, rules);
}

/**
 * Judge a response to the URL `url`, fetched at link depth `depth`. A page counts as stored when
 * it has content or links; a 200 with neither stands for the site's empty or error template (a
 * soft 404), which the build recognizes by its bytes once pages have bytes.
 */
export function judgeResponse(
  response: CorpusResponse,
  url: string,
  depth: number,
  rules: CrawlRules,
): Judgment {
  if (response.status >= 300 && response.status < 400 && response.location !== undefined) {
    return { outcome: "redirect", next: judgeLink(response.location, url, depth + 1, rules) };
  }
  if (response.status >= 500) return { outcome: "serverError" };
  if (response.status !== 200) return { outcome: "notFound" };
  return {
    outcome: response.contentId !== undefined || response.links.length > 0 ? "stored" : "emptyPage",
  };
}
