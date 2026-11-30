/** Types for src/corpus/hash.ts. */

/**
 * Every property drawn from the counter-based hash. Each gets its own salt, so one property's
 * draws never depend on another's.
 */
export type Salt =
  | "kind"
  | "duplicate"
  | "duplicateTarget"
  | "sizeA"
  | "sizeB"
  | "typeMismatch"
  | "crossLink"
  | "messCount"
  | "messGroup"
  | "messClass"
  | "messTarget"
  | "messForm";
