/** Types for src/corpus/config.ts. */

/**
 * What an asset is: the content the mirror keeps, as the project plan lists it. Pages carry
 * links; every other kind is a leaf. Stylesheets, scripts and icons are not part of the site.
 */
export type AssetKind = "page" | "image" | "document" | "audio" | "video";

/** One kind's share of reachable assets, its size distribution, and how it is served. */
export interface KindSpec {
  /** Share of reachable assets that are this kind. */
  share: number;
  /** Median size in bytes. */
  medianSize: number;
  /** The lognormal spread of sizes. */
  spread: number;
  extension: string;
  contentType: string;
}

/**
 * The corpus's run variables (docs/plans/2026-11-30-project-plan.md, "Run variables") and the
 * structure parameters ADR-0003 adds. Sizes are bytes; link shares are shares of a page's out-links.
 */
export interface CorpusConfig {
  seed: number;
  assetCount: number;
  fileSizeMin: number;
  fileSizeMax: number;
  corpusSizeMax: number;
  /** The kind mix and per-kind sizes: `fileSizeDistribution` in the run variables. */
  kinds: Record<AssetKind, KindSpec>;
  /** Share of non-page assets whose bytes another asset also has. */
  duplicateContentShare: number;
  externalLinkShare: number;
  outOfScopeShare: number;
  brokenResponseShare: number;
  noisyUrlShare: number;
  /** Share of all assets that nothing links to. */
  orphanShare: number;
  /** Share of assets served with a content type that does not match their extension. */
  typeMismatchShare: number;
  /** Child pages per page in the backbone tree. */
  pageFanout: number;
  /** Extra links per page to targets anywhere in the site. */
  crossLinksPerPage: number;
}
