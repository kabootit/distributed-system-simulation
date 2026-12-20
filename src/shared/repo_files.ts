/**
 * Walking the repository for the linters and the structure test.
 *
 * Paths are returned relative to the repo root with forward slashes, so findings
 * read the same on every machine and never contain a home directory.
 */
import type { RepoFiles } from "./types/repo_files.ts";

/** The repo root, derived from this file's location rather than the working directory. */
export const ROOT = decodeURIComponent(new URL("../../", import.meta.url).pathname);

/** Directories that are never linted: version control, tool settings, build output and runs. */
export const SKIP_DIRS = new Set([".git", ".claude", "build", "runs", "node_modules"]);

/** List every file and directory under the root, skipping SKIP_DIRS. */
export async function walkRepo(root: string = ROOT): Promise<RepoFiles> {
  const files: string[] = [];
  const dirs: string[] = [];
  // A loop, not iterator helpers: Deno.readDir is async, and the walk descends as it goes.
  async function walk(rel: string): Promise<void> {
    for await (const entry of Deno.readDir(rel === "" ? root : `${root}${rel}`)) {
      const path = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory && !SKIP_DIRS.has(entry.name)) {
        dirs.push(path);
        await walk(path);
      } else if (entry.isFile) {
        files.push(path);
      }
    }
  }
  await walk("");
  return { files: files.sort(), dirs: dirs.sort() };
}

/** Read a file by its repo-relative path. */
export function readRepoFile(path: string, root: string = ROOT): Promise<string> {
  return Deno.readTextFile(`${root}${path}`);
}
