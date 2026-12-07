/** Types for src/crawl/canonical.ts. */

/**
 * The crawler's rules (ADR-0007), as configuration. `disallow` stands in for the site's robots
 * exclusions: path prefixes an operator tells the crawl to leave alone.
 */
export interface CrawlRules {
  /** The one origin in scope, scheme and host. */
  origin: string;
  /** Query parameters that never change what a URL serves, by exact name. */
  trackingParams: string[];
  /** The same, by prefix, such as `utm_`. */
  trackingPrefixes: string[];
  /** Path prefixes the crawl must not fetch. */
  disallow: string[];
  /** The deepest link depth the crawl follows; the seed is depth 0. */
  depthLimit: number;
}

/** Why the crawler does not follow a link, judged from the link alone, before any fetch. */
export type SkipReason =
  /** Not an http or https URL: mail, phone, script and data links, or text no parser accepts. */
  | "notWeb"
  /** A fragment of the page that carries the link. */
  | "samePage"
  | "offDomain"
  /** A query string remains after the tracking parameters go: a static mirror cannot serve it. */
  | "query"
  | "disallowed"
  | "tooDeep";

/** The crawler's judgment of one link: the canonical URL to follow, or why not. */
export type Verdict =
  | { follow: true; url: string }
  | { follow: false; reason: SkipReason };

/** What the crawler concludes from one response. */
export type FetchOutcome =
  /** Content or a page with links: stored, and its links followed. */
  | "stored"
  /** A redirect: recorded, and its target judged as a link one level deeper. */
  | "redirect"
  | "notFound"
  | "serverError"
  /** A 200 with neither content nor links: the site's empty or error template. */
  | "emptyPage";

/** One response, judged. */
export interface Judgment {
  outcome: FetchOutcome;
  /** For a redirect: the verdict on where it points. */
  next?: Verdict;
}
