# Toolchain

**Deno and strict TypeScript for every task, script and test. Install nothing without asking;
`docs/requirements.md` lists every requirement. The project requires Deno 2.9.8 or later. A library
beyond the base stack arrives through a spike, an ADR and an explicit go-ahead.**

**Why:** the project is open source, so a contributor must be able to set it up from one document, and a
tool that appears mid-project is a requirement nobody wrote down. One runtime for everything keeps
quoting, globbing and version drift out of the way: every shell detour in an earlier project cost
something real, from an apostrophe in a path breaking quoting to a glob silently skipping a step.

## How to apply

- **Deno for tasks, scripts and tests.** Entry points go through `deno task`. Calling a system binary from
  `Deno.Command` is fine when a task needs one; the orchestration stays in TypeScript.
- **Never Python, perl, npm, npx or shell scripts**, including for throwaway work.
- **Imports:** relative files, `node:assert/strict` for tests, `jsr:@std/*` with a pinned major
  version, and `jsr:@zod/zod@4`, the one source of truth for every data shape (in
  `src/model/schemas.ts` once the first shape arrives). Nothing else without an ADR (below).
  `lint:security` checks every import, and `deno.lock`, committed and frozen, pins each remote
  module's hash.
- **Deno version.** `MIN_DENO` in `src/shared/deno_version.ts` is 2.9.8, and every task runs through
  `runTask()` (`src/shared/task.ts`), which checks it first, so an older Deno fails with one clear line.
  Raise it there and in `docs/requirements.md` together.
- **Source layout.** `src/` groups its code by concern with no loose files, and only `src/tasks/`
  (plus the runner) exits the process; see [docs/architecture.md](../architecture.md#code-organization).
  `test/structure_test.ts` enforces it.
- **Install nothing without asking**, one install at a time, naming the package, its source and why the
  existing tools are not enough. Add anything new to `docs/requirements.md` and to
  `deno task doctor`.

## Additional tech and algorithms

The simulation will need more than the base stack, and proven implementations beat writing hard
algorithms from scratch. Consensus in particular, if the design needs it, comes from an existing
library, not a hand-written Raft.

- **Fit test.** An addition belongs inside the simulation only if it runs on the simulation's virtual
  clock and simulated network (pluggable transport and timers), stays deterministic under a seed, and
  costs little enough for 100,000 simulated nodes. A library that fails the fit test can still serve
  as a reference design, or as a cross-check outside the simulation.
- **Process, for each addition:**
  1. a short spike that tests the fit test's claims on this machine, with the result recorded;
  2. an ADR: what, why, the alternatives, the license, and the project's maturity;
  3. an entry in `docs/requirements.md`;
  4. an explicit go-ahead before the install.
- **Exceptions are explicit.** Where an addition conflicts with a rule here (the jsr-only import
  list, no npm), its ADR states the exception, and `importAllowed` in `src/lint/security.ts` learns
  exactly that import.
- **Candidates so far:** the
  [project plan](../plans/2026-11-30-project-plan.md#additional-tech-and-algorithms) lists them, each
  still to evaluate.

Related: [security-first.md](security-first.md), [tests.md](tests.md).
