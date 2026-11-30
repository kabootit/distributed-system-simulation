/** Types for src/corpus/layout.ts. */

/**
 * Where each kind of id lives. Pages are `[0, pages)`, other reachable assets `[pages, reachable)`,
 * orphans `[reachable, assetCount)`.
 */
export interface Layout {
  assetCount: number;
  reachable: number;
  pages: number;
  /** Child pages per page. */
  fanout: number;
  /** Every page owns `perPage` resources; the first `extra` pages own one more. */
  perPage: number;
  extra: number;
}

/** Ids `first` up to, but not including, `end`. */
export interface IdRange {
  first: number;
  end: number;
}
