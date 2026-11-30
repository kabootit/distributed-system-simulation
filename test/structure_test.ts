/**
 * The src/ layout rules (docs/architecture.md, "Code organization"):
 *
 * - no files directly in src/, only concern folders;
 * - only src/tasks/ and the runner in src/shared/task.ts may exit the process or
 *   read arguments, so every library module is safe to import from a test;
 * - every task entry point goes through runTask(), which checks the Deno version;
 * - every `deno run` task in deno.json points at an entry point in src/tasks/;
 * - tests mirror sources: test/<concern>/<name>_test.ts tests src/<concern>/<name>.ts.
 */
import { deepStrictEqual } from "node:assert/strict";
import { readRepoFile, walkRepo } from "../src/shared/repo_files.ts";

const { files } = await walkRepo();
const sources = files.filter((f) => f.startsWith("src/") && f.endsWith(".ts"));
const read = (file: string): Promise<{ file: string; text: string }> =>
  readRepoFile(file).then((text) => ({ file, text }));

Deno.test("src/ holds only folders, no loose files", () => {
  deepStrictEqual(files.filter((f) => /^src\/[^/]+$/.test(f)), []);
});

Deno.test("only src/tasks/ and the runner exit the process or read arguments", async () => {
  const library = sources.filter((f) => !f.startsWith("src/tasks/") && f !== "src/shared/task.ts");
  const texts = await Promise.all(library.map(read));
  deepStrictEqual(
    texts.filter(({ text }) => /Deno\.exit\(|Deno\.args|import\.meta\.main/.test(text))
      .map(({ file }) => file),
    [],
  );
});

Deno.test("every task entry point runs through runTask()", async () => {
  const texts = await Promise.all(sources.filter((f) => f.startsWith("src/tasks/")).map(read));
  deepStrictEqual(
    texts.filter(({ text }) => !text.includes("await runTask(")).map(({ file }) => file),
    [],
  );
});

Deno.test("every deno run task points at src/tasks/", async () => {
  const tasks = JSON.parse(await readRepoFile("deno.json")).tasks as Record<string, string>;
  const wrong = Object.entries(tasks)
    .filter(([, command]) => command.includes("deno run"))
    .filter(([, command]) => !/\ssrc\/tasks\/[a-z0-9_]+\.ts(\s|$)/.test(command))
    .map(([name]) => name);
  deepStrictEqual(wrong, []);
});

Deno.test("every test mirrors a source file", () => {
  const unmatched = files
    .filter((f) =>
      f.startsWith("test/") && f.endsWith("_test.ts") && f !== "test/structure_test.ts"
    )
    .filter((f) => !files.includes(f.replace(/^test\//, "src/").replace(/_test\.ts$/, ".ts")));
  deepStrictEqual(unmatched, []);
});
