/**
 * The one place a task turns into a process exit code.
 *
 * Every entry point in src/tasks/ is `await runTask(main)`. Library modules
 * never call `Deno.exit` or read `Deno.args`, so tests can import them freely;
 * test/structure_test.ts enforces that this file and src/tasks/ are the only
 * exceptions.
 */
import { denoVersionProblem } from "./deno_version.ts";

/** How a task ends: `Deno.exit` in a real run, a recorder in a test. */
export type Exit = (code: number) => void;

/**
 * Check the Deno version, run `main`, and exit with the code it returns. On an older Deno, print
 * the problem and exit 1 without running `main`.
 */
export async function runTask(
  main: () => Promise<number>,
  exit: Exit = Deno.exit,
  running: string = Deno.version.deno,
): Promise<void> {
  const problem = denoVersionProblem(running);
  if (problem !== null) {
    console.error(problem);
    return exit(1);
  }
  exit(await main());
}
