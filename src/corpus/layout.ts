/**
 * The corpus's id layout (ADR-0003): structure computed from ids, never stored. Pages form a tree
 * from the seed (page 0) with a fixed fan-out; each page owns a contiguous slice of the other
 * assets; orphans sit past the reachable ids, where nothing links to them.
 */
import type { CorpusConfig } from "./types/config.ts";
import type { IdRange, Layout } from "./types/layout.ts";

/** The layout a configuration implies. */
export function layoutOf(config: CorpusConfig): Layout {
  const reachable = Math.floor(config.assetCount * (1 - config.orphanShare));
  const pages = Math.max(1, Math.floor(reachable * config.kinds.page.share));
  const resources = reachable - pages;
  return {
    assetCount: config.assetCount,
    reachable,
    pages,
    fanout: config.pageFanout,
    // Integer quotient and remainder, not a ratio: p × resources passes 2^53 at full scale.
    perPage: Math.floor(resources / pages),
    extra: resources % pages,
  };
}

export const isPage = (layout: Layout, id: number): boolean => id >= 0 && id < layout.pages;

export const isOrphan = (layout: Layout, id: number): boolean =>
  id >= layout.reachable && id < layout.assetCount;

/** A page's child pages in the backbone tree. */
export function childrenOf(layout: Layout, page: number): IdRange {
  const first = Math.min(layout.fanout * page + 1, layout.pages);
  return { first, end: Math.min(layout.fanout * page + layout.fanout + 1, layout.pages) };
}

/** A page's parent in the backbone tree; the seed has none. */
export function parentOf(layout: Layout, page: number): number | undefined {
  return page === 0 ? undefined : Math.floor((page - 1) / layout.fanout);
}

/** The first resource page `p` owns. */
function resourceStart(layout: Layout, page: number): number {
  return layout.pages + page * layout.perPage + Math.min(page, layout.extra);
}

/** The resources a page owns and links to. */
export function resourcesOf(layout: Layout, page: number): IdRange {
  return { first: resourceStart(layout, page), end: resourceStart(layout, page + 1) };
}

/** The page that owns a resource, the inverse of `resourcesOf`. */
export function ownerOf(layout: Layout, resource: number): number {
  const offset = resource - layout.pages;
  const inLonger = layout.extra * (layout.perPage + 1);
  return offset < inLonger
    ? Math.floor(offset / (layout.perPage + 1))
    : layout.extra + Math.floor((offset - inLonger) / layout.perPage);
}

/** A page's depth: link steps from the seed along the backbone. */
export function depthOf(layout: Layout, page: number): number {
  // A loop, not recursion: each step depends on the last, and the depth is small but unbounded.
  let depth = 0;
  for (let p = page; p > 0; p = Math.floor((p - 1) / layout.fanout)) depth++;
  return depth;
}
