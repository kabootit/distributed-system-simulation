# Tests

**Tests live in the top-level `test/` folder, never beside source, and mirror the source they cover.
Every check has a probe that shows it failing. Simulation tests run from a fixed seed.**

**Why:** source folders hold only source, so a reader never has to tell a test apart by its name alone,
and a check eyeballed once in a one-off command vanishes the moment it scrolls away. A check that has
never failed reads as coverage it may not give.

## How to apply

- **Where:** `test/` mirrors `src/`: `test/lint/docs_test.ts` tests `src/lint/docs.ts`.
  `test/structure_test.ts` fails on a test with no source file at the mirrored path, and
  `lint:security` flags any `*_test.ts` outside `test/`.
- **Probes for checks.** Every lint rule has a test showing it fail, built from strings assembled at run
  time so the test file does not trip the linter itself.
- **Deterministic.** A test that runs any part of the simulation fixes its seed, so a failure repeats
  exactly. A statistical check states its tolerance and the seed it ran with.
- **Small and fast by default.** `deno task test` runs in seconds. A test that needs a large run or a
  full-scale run is opt-in, behind its own task, and says how long it takes.
- **Never shipped.** Nothing in `src/` imports from `test/`.
- **Run** `deno task test`, or `deno task lint` for everything.

Related: [toolchain.md](toolchain.md), [verify-derived-values.md](verify-derived-values.md).
