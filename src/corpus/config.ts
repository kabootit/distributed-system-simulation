/**
 * The corpus's defaults at the target scale (ADR-0003). Every value is unvalidated: no real site
 * was measured to fit them; `deno task corpus:stats` checks the statistics they produce.
 */
import type { AssetKind, CorpusConfig } from "./types/config.ts";

/** Every kind, pages first, in the order kind draws walk them. */
export const KINDS: AssetKind[] = ["page", "image", "document", "audio", "video"];

const KB = 1_000;
const MB = 1_000_000;

export const DEFAULT_CORPUS: CorpusConfig = {
  seed: 1,
  assetCount: 1_000_000_000,
  fileSizeMin: 40,
  fileSizeMax: 100 * MB,
  corpusSizeMax: 100e12,
  kinds: {
    // Pages and images carry the small files (stubs and short notices; thumbnails and spacers)
    // through their wide spreads, so no separate tiny kind is needed.
    page: {
      share: 0.35,
      medianSize: 15 * KB,
      spread: 1.4,
      extension: "",
      contentType: "text/html",
    },
    image: {
      share: 0.606,
      medianSize: 10 * KB,
      spread: 1.8,
      extension: "jpg",
      contentType: "image/jpeg",
    },
    document: {
      share: 0.04,
      medianSize: 150 * KB,
      spread: 1.2,
      extension: "pdf",
      contentType: "application/pdf",
    },
    audio: {
      share: 0.003,
      medianSize: 3 * MB,
      spread: 0.8,
      extension: "mp3",
      contentType: "audio/mpeg",
    },
    video: {
      share: 0.001,
      medianSize: 10 * MB,
      spread: 1,
      extension: "mp4",
      contentType: "video/mp4",
    },
  },
  duplicateContentShare: 0.15,
  externalLinkShare: 0.3,
  outOfScopeShare: 0.05,
  brokenResponseShare: 0.03,
  noisyUrlShare: 0.1,
  orphanShare: 0.01,
  typeMismatchShare: 0.001,
  pageFanout: 20,
  crossLinksPerPage: 20,
};
