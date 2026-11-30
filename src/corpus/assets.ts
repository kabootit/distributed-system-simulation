/**
 * Assets (ADR-0003): each one's kind, content, size and type as a pure function of (seed, id).
 * Kind follows the asset's own id; a duplicate takes a popular item from a shared pool of its
 * kind, and size follows the content id, so every URL with the same bytes agrees on them.
 */
import { KINDS } from "./config.ts";
import { logUniform, normalFrom, SALT, unit } from "./hash.ts";
import { isOrphan, isPage, layoutOf } from "./layout.ts";
import type { Asset, Corpus } from "./types/assets.ts";
import type { AssetKind, CorpusConfig } from "./types/config.ts";

/** The site's origin: every canonical URL starts here. */
export const ORIGIN = "https://website.com";

/** A corpus ready for lookups. */
export function createCorpus(config: CorpusConfig): Corpus {
  const resourceKinds = KINDS.filter((k) => k !== "page");
  const total = resourceKinds.reduce((sum, k) => sum + config.kinds[k].share, 0);
  const shares = resourceKinds.map((k) => config.kinds[k].share / total);
  const resourceCuts = shares.map((_, i) => shares.slice(0, i + 1).reduce((a, b) => a + b, 0));
  return { config, layout: layoutOf(config), resourceKinds, resourceCuts };
}

/** An asset's kind, from its own id, so the kind mix holds whatever the duplicates do. */
export function kindOf(corpus: Corpus, id: number): AssetKind {
  if (isPage(corpus.layout, id)) return "page";
  const u = unit(corpus.config.seed, id, SALT.kind);
  const i = corpus.resourceCuts.findIndex((cut) => u < cut);
  return corpus.resourceKinds[i === -1 ? corpus.resourceKinds.length - 1 : i];
}

/**
 * The content id an asset's bytes come from: its own id, or, for a duplicate, a popular item from
 * a shared pool of its own kind. Shared content ids sit above `assetCount`, one block per kind
 * (`assetCount × (1 + kind index) + rank`), so they never collide with an asset id, and a duplicate
 * keeps its kind's sizes.
 */
export function contentIdOf(corpus: Corpus, id: number): number {
  const { config, layout } = corpus;
  if (isPage(layout, id) || unit(config.seed, id, SALT.duplicate) >= config.duplicateContentShare) {
    return id;
  }
  const kindIndex = corpus.resourceKinds.indexOf(kindOf(corpus, id));
  const rank = logUniform(unit(config.seed, id, SALT.duplicateTarget), 0, layout.reachable);
  return layout.assetCount * (1 + kindIndex) + rank;
}

/** The size of the bytes `contentId` names: lognormal for its kind, clamped to the file size range. */
export function sizeOf(corpus: Corpus, contentId: number, kind: AssetKind): number {
  const { config, layout } = corpus;
  const spec = config.kinds[kind];
  // A shared content id hashes as (rank, block) so the hash's inputs stay below 2^32.
  const block = Math.floor(contentId / layout.assetCount);
  const key = contentId % layout.assetCount;
  const z = normalFrom(
    unit(config.seed, key, SALT.sizeA, block),
    unit(config.seed, key, SALT.sizeB, block),
  );
  const raw = Math.round(spec.medianSize * Math.exp(spec.spread * z));
  return Math.min(config.fileSizeMax, Math.max(config.fileSizeMin, raw));
}

/** Everything the generator says about one asset. */
export function assetAt(corpus: Corpus, id: number): Asset {
  const contentId = contentIdOf(corpus, id);
  const kind = kindOf(corpus, id);
  const typeMismatch = unit(corpus.config.seed, id, SALT.typeMismatch) <
    corpus.config.typeMismatchShare;
  const contentType = !typeMismatch
    ? corpus.config.kinds[kind].contentType
    : kind === "page"
    ? "application/octet-stream"
    : "text/html";
  return {
    id,
    kind,
    contentId,
    size: sizeOf(corpus, contentId, kind),
    contentType,
    orphan: isOrphan(corpus.layout, id),
    typeMismatch,
  };
}

/** The path of an asset's canonical URL: `/` for the seed, `/p/<id>` for pages, `/a/<kind>/<id>.<ext>` otherwise. */
export function canonicalPath(corpus: Corpus, id: number): string {
  if (id === 0) return "/";
  if (isPage(corpus.layout, id)) return `/p/${id.toString(36)}`;
  const kind = kindOf(corpus, id);
  return `/a/${kind}/${id.toString(36)}.${corpus.config.kinds[kind].extension}`;
}

/** An asset's canonical URL. */
export function canonicalUrl(corpus: Corpus, id: number): string {
  return `${ORIGIN}${canonicalPath(corpus, id)}`;
}
