/** Types for src/corpus/links.ts. */

/**
 * The ground-truth class of a URL the generator emits. `asset` is a canonical in-scope asset;
 * `variant` a noisy form of one (tracking or session parameters, case, a trailing slash, a relative
 * or protocol-relative href). The rest are what a crawl must not keep.
 */
export type UrlClass =
  | "asset"
  | "variant"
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
  | "redirectOffDomain";

/** The groups the four link-share run variables set; each splits into classes by fixed weights. */
export type MessGroup = "external" | "outOfScope" | "broken" | "noisy";

/** One out-link of a page. */
export interface Link {
  /** The link as the page writes it: absolute, root-relative, relative or protocol-relative. */
  href: string;
  urlClass: UrlClass;
  /** For assets, variants and redirects to an asset: the asset the link stands for. */
  target?: number;
}
