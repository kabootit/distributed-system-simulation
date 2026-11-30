/** Types for src/corpus/assets.ts. */
import type { AssetKind, CorpusConfig } from "./config.ts";
import type { Layout } from "./layout.ts";

/** A configuration with what every lookup derives from it, computed once. */
export interface Corpus {
  config: CorpusConfig;
  layout: Layout;
  /** Non-page kinds, and the cumulative share each one reaches, for drawing a resource's kind. */
  resourceKinds: AssetKind[];
  resourceCuts: number[];
}

/** One asset, as the generator defines it. */
export interface Asset {
  id: number;
  kind: AssetKind;
  /**
   * The id of this asset's bytes: its own id, or, for a duplicate, a shared content id above
   * `assetCount`, which other assets of the same kind share.
   */
  contentId: number;
  size: number;
  contentType: string;
  orphan: boolean;
  typeMismatch: boolean;
}
