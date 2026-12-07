/** Types for src/crawl/score.ts. */
import type { UrlClass } from "../../corpus/types/links.ts";

/** Where following one link ends: an asset kept (its id, when the page is an asset), or nothing. */
export type LinkEnd =
  | { kept: true; assetId: number | undefined }
  | { kept: false };

/**
 * How a URL class fared: `pass` when every link was kept as the right asset or skipped, as its
 * class asks; `bounded` for a class nothing in a response tells apart from a real page, which the
 * depth limit bounds instead; `fail` otherwise.
 */
export type ScoreResult = "pass" | "bounded" | "fail";

/** The rules against ground truth, for the links of one URL class. */
export interface ScoreRow {
  urlClass: UrlClass;
  links: number;
  /** Kept, and as the asset the link stands for. */
  kept: number;
  /** Not kept, for a class the crawl must not keep. */
  skipped: number;
  /** A class the crawl must keep, not kept or kept as another asset. */
  missed: number;
  /** A class the crawl must not keep, kept. */
  wronglyKept: number;
  result: ScoreResult;
}
