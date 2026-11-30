import { deepStrictEqual, strictEqual } from "node:assert/strict";
import {
  audit,
  checkAnyExceptions,
  checkAttribution,
  checkClaudeSettings,
  checkHomePaths,
  checkImportMap,
  checkImports,
  checkPermissions,
  checkTestLocation,
  importAllowed,
  importsIn,
  REQUIRED_ASK,
  REQUIRED_DENY,
} from "../../src/lint/security.ts";
import type { Finding } from "../../src/lint/types/security.ts";

// Probe strings are assembled at runtime so this file never trips the linters itself.
const TRAILER = "Co-Authored" + "-By: Someone";
const FOOTER = "Generated" + " with [Claude Code](https://example.org)";
const HOME = "/Us" + "ers/alice";
const IGNORE = "// deno-lint" + "-ignore";
const NO_ANY = "no-explicit" + "-any";

Deno.test("an inline exception to no-explicit-any is a finding, for a line or a file", () => {
  deepStrictEqual(checks(checkAnyExceptions("x.ts", `${IGNORE} ${NO_ANY}`)), ["no-any"]);
  deepStrictEqual(checks(checkAnyExceptions("x.ts", `${IGNORE}-file ${NO_ANY}`)), ["no-any"]);
  deepStrictEqual(
    checks(checkAnyExceptions("x.ts", `${IGNORE} no-unused-vars ${NO_ANY}`)),
    ["no-any"],
  );
  deepStrictEqual(checkAnyExceptions("x.ts", `${IGNORE} no-unused-vars`), []);
  deepStrictEqual(checkAnyExceptions("x.ts", "the rule forbids any exception"), []);
});

const checks = (findings: Finding[]): string[] => findings.map((f) => f.check);

Deno.test("imports: relative, allowed built-ins, pinned @std and Zod 4 only", () => {
  strictEqual(importAllowed("./x.ts"), null);
  strictEqual(importAllowed("node:assert/strict"), null);
  strictEqual(importAllowed("jsr:@std/path@1"), null);
  strictEqual(typeof importAllowed("jsr:@std/path"), "string");
  strictEqual(typeof importAllowed("npm:left-pad"), "string");
  strictEqual(typeof importAllowed("https://example.org/mod.ts"), "string");
  strictEqual(typeof importAllowed("node:fs"), "string");
  strictEqual(importAllowed("jsr:@zod/zod@4"), null);
  strictEqual(importAllowed("jsr:@zod/zod@^4.6"), null);
  strictEqual(typeof importAllowed("jsr:@zod/zod"), "string");
  strictEqual(typeof importAllowed("jsr:@zod/zod@3"), "string");
  strictEqual(typeof importAllowed("jsr:@zod/zodiac@4"), "string");
  strictEqual(typeof importAllowed("jsr:@other/zod@4"), "string");
  strictEqual(typeof importAllowed("npm:zod@4"), "string");
});

Deno.test("import forms are found; comments are not imports", () => {
  const text =
    `import { a } from "./a.ts";\n// import { b } from "npm:b";\nconst m = await import("jsr:@std/c@1");`;
  deepStrictEqual(importsIn(text).sort(), ["./a.ts", "jsr:@std/c@1"]);
  deepStrictEqual(checks(checkImports("x.ts", `import x from "npm:x";`)), ["dependencies"]);
});

Deno.test("an import map is a finding", () => {
  deepStrictEqual(checks(checkImportMap({ imports: { x: "npm:x" } })), ["dependencies"]);
  deepStrictEqual(checkImportMap({}), []);
});

Deno.test("permissions: no -A and no unscoped --allow-*", () => {
  deepStrictEqual(checks(checkPermissions({ a: "deno run -A x.ts" })), ["permissions"]);
  deepStrictEqual(checks(checkPermissions({ a: "deno run --allow-read x.ts" })), ["permissions"]);
  deepStrictEqual(checks(checkPermissions({ a: "deno run --allow-run x.ts --allow-net" })), [
    "permissions",
    "permissions",
    "permissions",
  ]);
  deepStrictEqual(
    checkPermissions({ a: "deno run --allow-read=. --allow-write=runs x.ts" }),
    [],
  );
});

Deno.test("no task may reach the network, even scoped to one host", () => {
  deepStrictEqual(checks(checkPermissions({ a: "deno run --allow-net=example.org x.ts" })), [
    "permissions",
  ]);
  deepStrictEqual(checkPermissions({ a: "deno run src/tasks/measure_churn.ts" }), []);
});

Deno.test("a task writes only to runs or build", () => {
  deepStrictEqual(checkPermissions({ a: "deno run --allow-write=runs,build x.ts" }), []);
  for (const path of [".", "docs", "/tmp", "runs/../src", "runs/x"]) {
    deepStrictEqual(checks(checkPermissions({ a: `deno run --allow-write=${path} x.ts` })), [
      "permissions",
    ], path);
  }
});

Deno.test("a runnable binary is named by absolute path or by its ./build/ path", () => {
  deepStrictEqual(
    checkPermissions({ a: "deno run --allow-run=/usr/bin/sw_vers,./build/tool x.ts" }),
    [],
  );
  for (const bin of ["sw_vers", "build/tool", "./build/", "./build/../x", "./vendor/x"]) {
    deepStrictEqual(checks(checkPermissions({ a: `deno run --allow-run=${bin} x.ts` })), [
      "permissions",
    ], bin);
  }
});

Deno.test("Claude settings must keep the deny and ask entries", () => {
  const full = { permissions: { deny: REQUIRED_DENY, ask: REQUIRED_ASK } };
  deepStrictEqual(checkClaudeSettings(full), []);
  const noCurlDeny = {
    permissions: { deny: REQUIRED_DENY.filter((e) => e !== "Bash(curl:*)"), ask: REQUIRED_ASK },
  };
  deepStrictEqual(checks(checkClaudeSettings(noCurlDeny)), ["claude-settings"]);
  const noPushAsk = {
    permissions: { deny: REQUIRED_DENY, ask: REQUIRED_ASK.filter((e) => e !== "Bash(git push:*)") },
  };
  deepStrictEqual(checks(checkClaudeSettings(noPushAsk)), ["claude-settings"]);
});

Deno.test("AI attribution lines are findings", () => {
  deepStrictEqual(checks(checkAttribution("x.md", TRAILER)), ["no-attribution"]);
  deepStrictEqual(checks(checkAttribution("x.md", FOOTER)), ["no-attribution"]);
  deepStrictEqual(checkAttribution("x.md", "the rule forbids a `Co-Authored-By` trailer"), []);
});

Deno.test("home paths in code are findings", () => {
  deepStrictEqual(checks(checkHomePaths("x.ts", `const p = "${HOME}/runs";`)), ["personal-info"]);
  deepStrictEqual(checkHomePaths("x.ts", `const p = "/Users/<name>";`), []);
});

Deno.test("tests outside test/ are findings", () => {
  deepStrictEqual(checks(checkTestLocation(["src/a_test.ts", "test/a_test.ts"])), [
    "test-location",
  ]);
});

Deno.test("the repository itself has no security findings", async () => {
  deepStrictEqual(await audit(), []);
});
