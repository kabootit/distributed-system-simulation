/** Types for src/shared/repo_files.ts. */

/** Every file and folder in the repo, relative to the root, without a trailing slash. */
export interface RepoFiles {
  files: string[];
  dirs: string[];
}
