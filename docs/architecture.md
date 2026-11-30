# Architecture

How the code fits together. For now that is the code organization only: the simulation's components
and diagrams arrive with the design doc and the code, per the
[project plan](plans/2026-11-30-project-plan.md#order-of-work).

## Code organization

`src/` groups its code by concern, and a folder appears only when its first file arrives. The
folders so far:

| folder | holds |
| --- | --- |
| `src/tasks/` | one thin entry point per `deno task`, each `await runTask(main)`: `doctor.ts`, `lint_docs.ts`, `lint_security.ts` |
| `src/shared/` | `task.ts` (the runner), `deno_version.ts` (`MIN_DENO`), `repo_files.ts` (the repo walker) |
| `src/lint/` | `docs.ts` and `security.ts`, the mechanical checks behind `lint:docs` and `lint:security` |
| `src/setup/` | `doctor.ts`, the checks behind `deno task doctor` |

The rules, enforced by `test/structure_test.ts`:

- **No loose files** directly in `src/`.
- **Only entry points exit.** `src/tasks/*` and the runner `src/shared/task.ts` are the only code that
  calls `Deno.exit` or reads `Deno.args`, so every library module is safe to import from a test.
- **One way in.** Every task entry point runs through `runTask()`, which checks the Deno version first,
  and every `deno run` task in `deno.json` points at a file in `src/tasks/`.
- **Tests mirror sources:** `test/lint/docs_test.ts` tests `src/lint/docs.ts`, and every test file
  has a source file at the mirrored path.

The first data shape adds `src/model/schemas.ts`, the one place every data shape lives as a Zod
schema ([toolchain.md](rules/toolchain.md)).
