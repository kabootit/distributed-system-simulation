/** Types for src/lint/security.ts. */

/** Every check lint:security reports, so a misspelled check name fails `deno check`. */
export type SecurityCheck =
  | "dependencies"
  | "permissions"
  | "no-attribution"
  | "personal-info"
  | "test-location"
  | "no-any";

/** One security lint finding. */
export interface Finding {
  check: SecurityCheck;
  file: string;
  detail: string;
}

/** A repo file and its text. */
export interface TextFile {
  file: string;
  text: string;
}
