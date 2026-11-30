/** Types for src/shared/task.ts. */

/** How a task ends: `Deno.exit` in a real run, a recorder in a test. */
export type Exit = (code: number) => void;
