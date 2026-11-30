/**
 * Security lint: the mechanical half of docs/rules/security-first.md.
 *
 * Run by `deno task lint:security` (src/tasks/lint_security.ts).
 *
 * Each check enforces one invariant; the judgment half (is a new capability
 * appropriate at all) is the security-audit skill. Every check is a pure
 * function with a failing probe in test/lint/security_test.ts: a check that
 * cannot go red reads as coverage it does not give.
 */
import { readRepoFile, walkRepo } from "../shared/repo_files.ts";
import type { ClaudeSettings, Finding, TextFile } from "./types/security.ts";

/** Deny entries that .claude/settings.json must keep (docs/rules/security-first.md). */
export const REQUIRED_DENY = [
  "Bash(brew install:*)",
  "Bash(brew upgrade:*)",
  "Bash(npm:*)",
  "Bash(npx:*)",
  "Bash(pip:*)",
  "Bash(pip3:*)",
  "Bash(python:*)",
  "Bash(python3:*)",
  "Bash(curl:*)",
  "Bash(wget:*)",
];

/**
 * Entries that must prompt rather than run (docs/rules/git.md). Push and remote
 * changes prompt instead of being denied, so an explicitly requested push works
 * while nothing leaves the machine without a confirmation.
 */
export const REQUIRED_ASK = [
  "Bash(git add:*)",
  "Bash(git commit:*)",
  "Bash(git push:*)",
  "Bash(git remote add:*)",
  "Bash(git remote set-url:*)",
  "Bash(gh repo create:*)",
];

/** Built-in modules that may be imported without a version pin. */
const BUILTINS = new Set(["node:assert/strict"]);

// --- dependencies ----------------------------------------------------------

/**
 * What may be imported: relative files, a short list of Deno built-ins, the
 * Deno standard library with a pinned major version, and Zod 4 (the schema
 * library, docs/rules/toolchain.md). Everything else fails until an ADR approves
 * it and this function learns it.
 */
export function importAllowed(spec: string): string | null {
  if (BUILTINS.has(spec)) return null;
  if (spec.startsWith("./") || spec.startsWith("../")) return null;
  if (spec.startsWith("jsr:@zod/zod")) {
    return /^jsr:@zod\/zod@\^?4(\.\d+){0,2}(\/[a-z0-9/]+)?$/.test(spec)
      ? null
      : "Zod must be jsr:@zod/zod@4, its major version pinned";
  }
  if (spec.startsWith("jsr:@std/")) {
    return /@\^?\d/.test(spec.slice("jsr:@std/".length))
      ? null
      : "must pin a major version, e.g. jsr:@std/assert@1";
  }
  return "not a relative file, an allowed built-in, jsr:@std/* or jsr:@zod/zod@4";
}

/** Drop whole comment lines, so prose about an import is not read as one. */
function codeOnly(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const t = line.trimStart();
      return t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") ? "" : line;
    })
    .join("\n");
}

const IMPORT_FORMS = [
  /^\s*(?:import|export)\b[^"';]*?\bfrom\s*["']([^"']+)["']/gm,
  /^\s*import\s*["']([^"']+)["']/gm,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
];

/** Every module specifier in a TypeScript source. */
export function importsIn(text: string): string[] {
  const code = codeOnly(text);
  return [...new Set(IMPORT_FORMS.flatMap((form) => [...code.matchAll(form)].map((m) => m[1])))];
}

export function checkImports(file: string, text: string): Finding[] {
  return importsIn(text).flatMap((spec) => {
    const why = importAllowed(spec);
    return why === null
      ? []
      : [{ check: "dependencies", file, detail: `imports "${spec}": ${why}` }];
  });
}

/** An import map hides real specifiers from checkImports. */
export function checkImportMap(config: Record<string, unknown>): Finding[] {
  const imports = config.imports as Record<string, string> | undefined;
  return imports && Object.keys(imports).length > 0
    ? [{ check: "dependencies", file: "deno.json", detail: "declares an import map" }]
    : [];
}

// --- permissions -----------------------------------------------------------

/**
 * An --allow-run entry that cannot resolve through PATH: an absolute path, or a binary this repo
 * builds, named by its repo-relative path under ./build/ (an absolute repo path would put a home
 * directory in deno.json).
 */
export const runPathAllowed = (bin: string): boolean =>
  bin.startsWith("/") || (/^\.\/build\/[\w./-]+$/.test(bin) && !bin.includes(".."));

/** No -A, every --allow-* flag scoped with =value, and every runnable binary named by path. */
export function checkPermissions(tasks: Record<string, string>): Finding[] {
  const finding = (detail: string): Finding => ({
    check: "permissions",
    file: "deno.json",
    detail,
  });
  return Object.entries(tasks).flatMap(([task, command]) => [
    ...(/(^|\s)(-A|--allow-all)(\s|$)/.test(command)
      ? [finding(`task "${task}" grants --allow-all`)]
      : []),
    // A binary named without a path resolves through PATH, where another directory could shadow it.
    ...[...command.matchAll(/--allow-run=(\S+)/g)]
      .flatMap(([, list]) => list.split(",").filter((b) => !runPathAllowed(b)))
      .map((bin) =>
        finding(
          `task "${task}" allows running "${bin}" by name; use its absolute path, or ./build/ for a binary built here`,
        )
      ),
    ...[...command.matchAll(/--allow-[a-z-]+(?![=a-z-])/g)]
      .map((m) => finding(`task "${task}" grants blanket ${m[0]}`)),
    // security-first.md: the simulation never touches the network, and no task needs it.
    ...(/--allow-net\b/.test(command)
      ? [finding(`task "${task}" grants network access; no task may hold --allow-net`)]
      : []),
    // security-first.md: writes go only to the run-output folder or build output.
    ...[...command.matchAll(/--allow-write=(\S+)/g)]
      .flatMap(([, list]) => list.split(",").filter((path) => !WRITABLE.has(path)))
      .map((path) =>
        finding(
          `task "${task}" may write to "${path}"; only ${[...WRITABLE].join(" and ")} allowed`,
        )
      ),
  ]);
}

/** The only folders a task may write to: simulation runs and build output (security-first.md). */
export const WRITABLE: ReadonlySet<string> = new Set(["runs", "build"]);

// --- Claude Code settings --------------------------------------------------

/** The committed deny and ask lists still hold the required entries. */
export function checkClaudeSettings(settings: unknown): Finding[] {
  // The one place parsed settings JSON gets a type: Claude Code's format, of which only the
  // permission lists matter here (src/lint/types/security.ts).
  const permissions = (settings as ClaudeSettings)?.permissions;
  const deny = new Set(permissions?.deny ?? []);
  const ask = new Set(permissions?.ask ?? []);
  return [
    ...REQUIRED_DENY.filter((e) => !deny.has(e)).map((e): Finding => ({
      check: "claude-settings",
      file: ".claude/settings.json",
      detail: `deny list is missing ${e}`,
    })),
    ...REQUIRED_ASK.filter((e) => !ask.has(e)).map((e): Finding => ({
      check: "claude-settings",
      file: ".claude/settings.json",
      detail: `ask list is missing ${e}`,
    })),
  ];
}

// --- text in any file ------------------------------------------------------

/** docs/rules/git.md: no AI attribution trailers or footers anywhere. */
export function checkAttribution(file: string, text: string): Finding[] {
  return text.split("\n").flatMap((line, i) =>
    /^\s*Co-Authored-By:/i.test(line) || /Generated with \[?Claude/i.test(line)
      ? [{ check: "no-attribution", file, detail: `line ${i + 1} carries an AI attribution line` }]
      : []
  );
}

/** No home-directory paths in code (docs are covered by lint:docs). */
export function checkHomePaths(file: string, text: string): Finding[] {
  const m = text.match(/\/Users\/(?!<name>)[^/\s`'")<>\]]+/);
  return m ? [{ check: "personal-info", file, detail: `home-directory path ${m[0]}` }] : [];
}

/**
 * docs/rules/types.md: no inline exception to the no-`any` lint rule. A `deno-lint-ignore` comment
 * naming `no-explicit-any`, for a line or the whole file, is a finding.
 */
export function checkAnyExceptions(file: string, text: string): Finding[] {
  return text.split("\n").flatMap((line, i): Finding[] =>
    /deno-lint-ignore(-file)?\b.*\bno-explicit-any\b/.test(line)
      ? [{ check: "no-any", file, detail: `line ${i + 1} switches off no-explicit-any` }]
      : []
  );
}

/** docs/rules/tests.md: tests live in test/, never beside source. */
export function checkTestLocation(files: string[]): Finding[] {
  return files
    .filter((f) => /_test\.ts$/.test(f) && !f.startsWith("test/"))
    .map((f) => ({ check: "test-location", file: f, detail: "tests belong in test/" }));
}

// --- runner ----------------------------------------------------------------

const TEXT_EXTENSIONS = /\.(md|ts|json|jsonc)$/;

/** Every check over the repository as it stands. */
export async function audit(): Promise<Finding[]> {
  const { files } = await walkRepo();
  const read = (file: string): Promise<TextFile> =>
    readRepoFile(file).then((text) => ({ file, text }));

  const config = JSON.parse(await readRepoFile("deno.json"));
  const sources = await Promise.all(files.filter((f) => f.endsWith(".ts")).map(read));
  const texts = await Promise.all(files.filter((f) => TEXT_EXTENSIONS.test(f)).map(read));
  const settings: Finding[] = files.includes(".claude/settings.json")
    ? checkClaudeSettings(JSON.parse(await readRepoFile(".claude/settings.json")))
    : [{ check: "claude-settings", file: ".claude/settings.json", detail: "missing" }];

  return [
    ...checkImportMap(config),
    ...checkPermissions(config.tasks ?? {}),
    ...sources.flatMap(({ file, text }) => [
      ...checkImports(file, text),
      ...checkAnyExceptions(file, text),
    ]),
    ...settings,
    ...texts.flatMap(({ file, text }) => [
      ...checkAttribution(file, text),
      ...(file.endsWith(".md") ? [] : checkHomePaths(file, text)),
    ]),
    ...checkTestLocation(files),
  ];
}
