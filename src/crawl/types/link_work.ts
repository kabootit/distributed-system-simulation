/** Types for src/crawl/link_work.ts. */

/** What the link work over a range of pages found. */
export interface LinkWork {
  pages: number;
  /** Links on those pages. */
  links: number;
  /** Links the crawler's rules follow. */
  followed: number;
  /** Followed links whose canonical URL names an asset. */
  assetLinks: number;
}

/** The message a link worker takes: a corpus size, and `count` page ids from `first`, `step` apart. */
export interface LinkWorkRequest {
  assetCount: number;
  first: number;
  count: number;
  step: number;
}
