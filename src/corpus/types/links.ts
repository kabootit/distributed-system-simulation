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

/**
 * A page's out-links as numbers, before any href exists: one entry per link, in link order. The
 * arrays grow to fit the largest page drawn so far, and each call overwrites the last.
 */
export interface LinkDraws {
  /** How many links the last call drew. */
  count: number;
  /** Each link's class, as its code in `CLASS_CODE`. */
  classCode: Uint8Array;
  /** A mess link's own number, which its href carries; 0 for a clean link. */
  n: Uint32Array;
  /** The asset a clean link names, or the asset a mess link's draw points at. */
  target: Uint32Array;
  /** The uniform that picks a mess link's form; 0 for a clean link. */
  form: Float64Array;
}

/**
 * A corpus's mess shares in the form a draw uses: a uniform picks the first option whose cut it
 * falls below.
 */
export interface MessCuts {
  /** The share of a page's out-links that are mess. */
  share: number;
  /** The running shares of the four groups. */
  groups: number[];
  /** For each group, the running shares of its classes. */
  classes: number[][];
  /** For each group, the code of each of its classes. */
  codes: number[][];
}

/** One out-link of a page. */
export interface Link {
  /** The link as the page writes it: absolute, root-relative, relative or protocol-relative. */
  href: string;
  urlClass: UrlClass;
  /** For assets, variants and redirects to an asset: the asset the link stands for. */
  target?: number;
}
