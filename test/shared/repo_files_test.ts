import { strictEqual } from "node:assert/strict";
import { readRepoFile, SKIP_DIRS, walkRepo } from "../../src/shared/repo_files.ts";

const { files, dirs } = await walkRepo();

Deno.test("the walk finds the repo's own files, by repo-relative path", () => {
  strictEqual(files.includes("deno.json"), true);
  strictEqual(files.includes("src/shared/repo_files.ts"), true);
  strictEqual(dirs.includes("src/shared"), true);
  strictEqual(files.some((f) => f.startsWith("/")), false);
});

Deno.test("the walk skips version control, .claude, build output and simulation runs", () => {
  const skipped = (path: string): boolean => path.split("/").some((part) => SKIP_DIRS.has(part));
  strictEqual([...files, ...dirs].some(skipped), false);
  strictEqual([...files, ...dirs].some((path) => path.startsWith(".claude")), false);
});

Deno.test("the walk returns sorted lists", () => {
  strictEqual(files.join("\n"), [...files].sort().join("\n"));
  strictEqual(dirs.join("\n"), [...dirs].sort().join("\n"));
});

Deno.test("a file reads by its repo-relative path", async () => {
  strictEqual(JSON.parse(await readRepoFile("deno.json")).lock.frozen, true);
});
