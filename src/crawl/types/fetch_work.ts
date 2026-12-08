/** Types for src/crawl/fetch_work.ts. */
import type { Corpus } from "../../corpus/types/assets.ts";
import type { LinkDraws } from "../../corpus/types/links.ts";
import type { CrawlRules } from "./canonical.ts";

/**
 * How a fetch gets its answer and its links: `text` writes each URL and href out and runs the
 * crawler's rules on the text (the reference); `ids` works from the generator's numbers alone.
 */
export type FetchMode = "text" | "ids";

/**
 * One batch's URLs: each key's two parts and its link depth, in the first `count` entries. Each
 * array owns a plain buffer, here and in a result, so a thread can hand it to another.
 */
export interface BatchUrls {
  count: number;
  numbers: Uint32Array<ArrayBuffer>;
  codes: Uint8Array<ArrayBuffer>;
  depths: Uint8Array<ArrayBuffer>;
}

/** URLs to fetch, batch after batch: `batchEnds` holds where each batch ends in the arrays. */
export interface FetchRequest extends BatchUrls {
  batchEnds: Uint32Array<ArrayBuffer>;
}

/**
 * What one URL's fetch found, before it joins its batch's totals. One record serves every URL in
 * turn; its link arrays grow to the longest page.
 */
export interface UrlFetch {
  /** The outcome's code, with the top bit set when the response carried an asset. */
  outcome: number;
  /** The size in bytes of the asset the response carried, or 0. */
  size: number;
  /** Links on the page, followed or not. */
  found: number;
  /** Links not followed, one count per skip reason. */
  skips: Uint32Array;
  /** Followed links, in page order: each one's key, as its number and its code. */
  linkNumber: Uint32Array;
  linkCode: Uint8Array;
  links: number;
}

/**
 * What fetching a request's URLs gave, in typed arrays so a result crosses threads without a
 * copy. Totals are per batch, since the crawl loop counts a batch at a time. Followed links
 * come in two streams, URL after URL:
 *
 * - links to deliver, each as its key;
 * - links whose target the frontier had already seen when the fetch looked, each as the shard
 *   that owns the target: such a link only adds to that shard's count of links received.
 */
export interface FetchResult {
  /** Per batch and outcome: URLs with that outcome. */
  outcomes: Uint32Array<ArrayBuffer>;
  /** Per batch and skip reason: links not followed. */
  skips: Uint32Array<ArrayBuffer>;
  /** Per batch: stored pages that carried no asset. */
  storedOther: Uint32Array<ArrayBuffer>;
  /** Per batch: links on its pages, followed or not. */
  linksFound: Uint32Array<ArrayBuffer>;
  /** Per batch: the deepest link depth of a URL whose response carried an asset. */
  deepestAsset: Uint8Array<ArrayBuffer>;
  /** Per batch: bytes of the assets its URLs name. */
  bytes: Float64Array<ArrayBuffer>;
  /** Per URL: where its links to deliver end; they start where the URL before it ends. */
  linkEnd: Uint32Array<ArrayBuffer>;
  /** Per URL: where its links to seen targets end, likewise. */
  seenEnd: Uint32Array<ArrayBuffer>;
  /** Links to deliver: each one's key, as its number and its code. */
  linkNumber: Uint32Array<ArrayBuffer>;
  linkCode: Uint8Array<ArrayBuffer>;
  links: number;
  /** Links to seen targets: each one's shard. */
  seenShard: Uint16Array<ArrayBuffer>;
  seenLinks: number;
  /** URLs also fetched by text, and how many of those disagreed with the id path. */
  sampled: number;
  mismatches: number;
}

/**
 * What a fetch context may take besides its corpus, rules and mode. The frontier's key
 * functions let a URL of no known shape keep its text. The frontier's seen bits and shard count
 * let a fetch tell which followed links lead to URLs already seen.
 */
export interface ContextExtras {
  keyOf?: (url: string) => number;
  urlOf?: (number: number, code: number) => string;
  seen?: Uint32Array;
  shards?: number;
}

/** The link shapes the id path judges without text; each covers one or more forms. */
export type ShapeName =
  | "asset"
  | "variant"
  | "absoluteAsset"
  | "external"
  | "scheme"
  | "dynamic"
  | "trap"
  | "notFound"
  | "softNotFound"
  | "serverError"
  | "redirect"
  | "redirectChain"
  | "redirectLoop"
  | "redirectOffDomain"
  | "chainNext"
  | "loopNext"
  | "moved";

/**
 * What the crawler's rules do with each link shape, worked out once by running the rules on one
 * href of each shape (src/crawl/fetch_work.ts).
 */
export interface IdRules {
  /** Per shape and form: -1 to follow, or the code of the reason to skip. */
  verdict: Int8Array;
  /** Every asset link is followed whatever the asset's type, and likewise every variant. */
  assetsFollow: boolean;
  variantsFollow: boolean;
}

/** One href the calibration judges: the shape it stands for, and the URL it must lead to. */
export interface Probe {
  shape: number;
  href: string;
  /** The canonical URL a followed link must give; undefined when the id path cannot follow it. */
  expect: string | undefined;
}

/** Everything a fetch needs besides the URLs. Nothing in it changes during a crawl. */
export interface FetchContext {
  corpus: Corpus;
  rules: CrawlRules;
  mode: FetchMode;
  /** A URL is also fetched by text when the hash of its key falls below this. */
  sampleCut: number;
  /** Set in `ids` mode. */
  idRules: IdRules | undefined;
  /** A canonical URL's key as one number. */
  keyOf: (url: string) => number;
  /** A key's canonical URL. */
  urlOf: (number: number, code: number) => string;
  /**
   * The frontier's seen bits, one per asset id, and its shard count. The frontier's thread alone
   * sets bits, and never clears one, so a bit read as set here stays set. Undefined when the
   * fetch has no frontier to look at.
   */
  seen: Uint32Array | undefined;
  shards: number;
  /** Reused by every page fetch. */
  draws: LinkDraws;
  /** Reused for every URL's fetch, and for its second fetch by text when the URL is compared. */
  one: UrlFetch;
  other: UrlFetch;
  /** Reused as the request of a fetch of one batch. */
  oneBatch: FetchRequest;
}

/**
 * A batch's part of a result: the result, the batch's index in it, and the index of the batch's
 * first URL in it.
 */
export interface BatchWork {
  result: FetchResult;
  batch: number;
  first: number;
}

/** URLs fetched both by ids and by text, and how many of them disagreed. */
export interface SampleTotals {
  sampled: number;
  mismatches: number;
}
