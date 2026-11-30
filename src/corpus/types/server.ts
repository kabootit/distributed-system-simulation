/** Types for src/corpus/server.ts. */
import type { Corpus } from "./assets.ts";
import type { Link, UrlClass } from "./links.ts";

/** What website.com answers for one URL. */
export interface CorpusResponse {
  /** The HTTP status, or 0 when the URL is not website.com's to answer (another host, a scheme). */
  status: number;
  /** The URL's ground-truth class. */
  urlClass: UrlClass;
  contentType?: string;
  /** Where a redirect points, as an absolute URL. */
  location?: string;
  /** For an asset or a variant of one: the asset served, its content id and its size. */
  assetId?: number;
  contentId?: number;
  size?: number;
  links: Link[];
}

/** One route: a path pattern, matched on the lowercased path, and how to answer it. */
export interface Route {
  pattern: RegExp;
  answer: (corpus: Corpus, match: RegExpMatchArray, url: URL) => CorpusResponse;
}
