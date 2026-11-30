/** Types for src/lint/docs.ts. */

/** Dated page folders whose names and frontmatter checkDated checks. */
export type DatedKind = "note" | "learning";

/** Every rule lint:docs reports, so a misspelled rule name fails `deno check`. */
export type DocsRule =
  | "em-dash"
  | "passive-voice"
  | "personal-info"
  | "fence-lang"
  | "dead-link"
  | "dead-anchor"
  | "adr-name"
  | "adr-frontmatter"
  | "adr-heading"
  | "adr-unlisted"
  | "adr-sequence"
  | `${DatedKind}-name`
  | `${DatedKind}-frontmatter`
  | "plan-name"
  | "plan-heading"
  | "manual-test-name"
  | "manual-test-frontmatter"
  | "manual-test-heading"
  | "manual-test-section"
  | "manual-test-unlisted"
  | "unreachable";

/** One docs lint finding. */
export interface Finding {
  rule: DocsRule;
  file: string;
  line: number;
  detail: string;
}

/** A markdown file in memory. */
export interface Doc {
  /** Repo-relative path with forward slashes. */
  path: string;
  text: string;
}

/** An inline markdown link and the 1-based line it sits on. */
export interface Link {
  target: string;
  line: number;
}

/** A heading's text and its 1-based line. */
export interface Heading {
  text: string;
  line: number;
}

/** Every markdown file in the repo, with the file and folder sets that link checks need. */
export interface LoadedDocs {
  docs: Doc[];
  files: Set<string>;
  dirs: Set<string>;
}
