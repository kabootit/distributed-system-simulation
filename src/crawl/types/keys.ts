/** Types for src/crawl/keys.ts. */

/**
 * The shapes a canonical URL can take, each with its own key space: an asset, each other shape
 * website.com emits, and `other` for a URL of no known shape, which keeps its text in a table.
 */
export type PatternName =
  | "asset"
  | "missing"
  | "gone"
  | "error"
  | "redirect"
  | "offDomain"
  | "chain"
  | "loop"
  | "calendar"
  | "other";

/** The numbers a path of some pattern carries: its main number, and a small second one. */
export interface KeyParts {
  number: number;
  /** A chain's hops left or a loop's position; 0 for the other patterns. */
  sub: number;
}

/** One non-asset URL shape: how to read its numbers from a path, and how to write the path back. */
export interface KeyPattern {
  name: Exclude<PatternName, "asset" | "other">;
  match: RegExp;
  parse: (match: RegExpMatchArray) => KeyParts;
  path: (number: number, sub: number) => string;
}
