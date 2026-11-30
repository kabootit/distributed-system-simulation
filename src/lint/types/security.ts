/** Types for src/lint/security.ts. */

/** Every check lint:security reports, so a misspelled check name fails `deno check`. */
export type SecurityCheck =
  | "dependencies"
  | "permissions"
  | "claude-settings"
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

/**
 * The part of `.claude/settings.json` the checks read. Claude Code owns the file's format; this
 * names only the permission lists, and the reader casts the parsed JSON to it once.
 */
export interface ClaudeSettings {
  permissions?: {
    deny?: string[];
    ask?: string[];
  };
}

/** A repo file and its text. */
export interface TextFile {
  file: string;
  text: string;
}
