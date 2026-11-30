/**
 * The src/ layout rules (docs/architecture.md, "Code organization"):
 *
 * - no files directly in src/, only concern folders;
 * - only src/tasks/ and the runner in src/shared/task.ts may exit the process or
 *   read arguments, so every library module is safe to import from a test;
 * - every task entry point goes through runTask(), which checks the Deno version;
 * - every `deno run` task in deno.json points at an entry point in src/tasks/;
 * - tests mirror sources: test/<concern>/<name>_test.ts tests src/<concern>/<name>.ts;
 * - types live apart from code (docs/rules/types.md): `type` and `interface` declarations only in
 *   a `types/` file named after the module beside it, and nothing else in a types file; and a
 *   top-level object constant states its type instead of leaving it to inference.
 */
import { deepStrictEqual } from "node:assert/strict";
import { readRepoFile, walkRepo } from "../src/shared/repo_files.ts";
import type { TextFile } from "../src/lint/types/security.ts";

const { files } = await walkRepo();
const sources = files.filter((f) => f.startsWith("src/") && f.endsWith(".ts"));
const read = (file: string): Promise<TextFile> =>
  readRepoFile(file).then((text) => ({ file, text }));

const typescript = files.filter((f) => /^(src|test)\//.test(f) && f.endsWith(".ts"));
const isTypesFile = (f: string): boolean => /\/types\/[^/]+\.ts$/.test(f);

/** Lines that match a pattern, as `file:line` so a failure points at them. */
const matching = (texts: TextFile[], pattern: RegExp): string[] =>
  texts.flatMap(({ file, text }) =>
    text.split("\n").flatMap((line, i) => pattern.test(line) ? [`${file}:${i + 1}`] : [])
  );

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

Deno.test("type and interface declarations live only in types/ files", async () => {
  const code = await Promise.all(typescript.filter((f) => !isTypesFile(f)).map(read));
  deepStrictEqual(matching(code, /^\s*(export\s+)?(declare\s+)?(type|interface)\s+\w/), []);
});

Deno.test("a top-level object constant states its type", async () => {
  const code = await Promise.all(typescript.filter((f) => !isTypesFile(f)).map(read));
  deepStrictEqual(matching(code, /^(export\s+)?const\s+\w+\s*=\s*\{/), []);
});

Deno.test("a types file holds no runtime code", async () => {
  const types = await Promise.all(typescript.filter(isTypesFile).map(read));
  deepStrictEqual(
    matching(types, /^\s*(export\s+)?(default\s+)?(const|let|var|function|class|async|enum)\b/),
    [],
  );
});

Deno.test("each types file is named after the module beside it", () => {
  const orphans = typescript.filter(isTypesFile)
    .filter((f) => !files.includes(f.replace(/\/types\/([^/]+\.ts)$/, "/$1")));
  deepStrictEqual(orphans, []);
});
