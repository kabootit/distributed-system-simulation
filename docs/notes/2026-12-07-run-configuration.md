---
title: "Deliverable 8, run configuration, the run folder and compare: Delivery Notes"
description: "ADR-0009, deno task run and deno task compare. One Zod schema holds the run variables that built code reads; a run takes a preset, a config file and --set overrides, and writes its configuration, results and report under runs/. A full-scale run through the new task passed in 403.9 s and 13.93 GB. A deadline on the calling thread closes the hole Deliverable 7 left in the hard limit. Zod 4 is the first dependency."
---

# Deliverable 8, run configuration, the run folder and compare: Delivery Notes

> Delivery record for Deliverable 8 of the [project plan](../plans/2026-11-30-project-plan.md#run-variables-reports-and-comparison),
> built to the [run configuration plan](../plans/2026-12-07-run-configuration.md).
> [ADR-0009](../adr/0009-run-configuration-and-reports.md) records the decisions.

## Status

**Built, lint passing, checked by hand, committed and pushed** to the public GitHub repo, on the
branch `008-run-configuration` (from `main` at `1b27b2c`) and on `main`, which fast-forwards to
it.

Two commits after the deliverable's own change how the repo holds its instructions: `AGENTS.md`
replaces `CLAUDE.md`, the skills move to `docs/skills/`, and the check of `.claude/settings.json`
moves from `lint:security` to [security-first.md](../rules/security-first.md). With that check's
test gone, the suite holds 319 tests; the counts below are from before.

| Piece | State |
| --- | --- |
| ADR-0009, run configuration and reports | Written, `active` |
| The schema of the run variables, with presets, config files and `--set` | Done |
| `deno task run` and the run folder | Done; a full-scale run passed inside both limits |
| `deno task compare` | Done |
| Sweeps and charts | **Not in this deliverable,** by the user's choice in plan mode |
| The deadline for threads stuck at the barrier | Done; Deliverable 7's fault 12 now fails a test |
| Zod 4, the first dependency | Added on the user's go-ahead; pinned in a frozen `deno.lock` |
| The manual test `run-and-compare` | Written; every command in it run as written |
| Requirements, design doc, project plan, architecture, `CLAUDE.md`, README, Terms, TODO | Updated |
| `docs-review` and `security-audit` passes, the fault pass | Done; findings below |

## Plan summary

Until now the run variables lived in three code constants, and a run's results existed only on
the terminal. The project plan asks for one schema of the variables, a folder per run, a
comparison of runs, and sweeps with charts. In plan mode the user chose the first three for this
deliverable, gave the go-ahead for Zod, and asked for the fix to the hole Deliverable 7 left in
the hard limit.

## What shipped

### Code and tests

The Deno sources and their tests:

| Path | Content |
| --- | --- |
| `src/model/schemas.ts` | `runConfigSchema` (every run variable that built code reads: its range, and its default from the code's own constants), `parseConfig`, `defaultConfig`, `NOT_BUILT`; `metricSchema` and `resultsSchema` |
| `src/run/presets.ts` | `target`, `quick` and `harsh-churn`; `quick` when a run names none |
| `src/run/config.ts` | `readArgs` (the command line), `parseSet`, `layer` (defaults, preset, file, overrides), `differences`, `resolve` (into what the engine takes) |
| `src/run/run.ts` | `refusal` (a run estimated past a limit), `runOnce`, `runFolder` and `stamp`, `writeRun` |
| `src/run/results.ts` | `metricsOf` and `buildResults`: each metric with its goal, verdict, technique, validation and estimate |
| `src/run/report.ts` | `reportOf` and its tables |
| `src/run/compare.ts` | `loadRun` (a run back through the schemas), `differingVariables`, `change`, `compareReport` |
| `src/tasks/run.ts`, `src/tasks/compare.ts` | the two tasks; the only code here that reads the disk or writes to it |
| `src/shared/deadline.ts` | `withDeadline`: work, or a rejection once a deadline passes |
| `src/crawl/windowed.ts` | the calling thread ends loop threads that have not answered 10 s past the wall limit |
| `src/crawl/full_scale.ts` | `runFullScale` takes a resolved setup; `targetSetup` builds the target's |
| `src/analysis/estimates.ts` | `batchLossChance` and `ownerlessShare`, the two closed forms of ADR-0005 |
| `deno.json`, `deno.lock`, `configs/example.json` | the tasks `run` and `compare`; Zod 4.6.7 pinned; an example config file |
| `test/` | 320 tests in all, 46 more than Deliverable 7 left: the schemas, the layers and the command line, the presets, a run and its folder, the results, the report, compare, the deadline, the two closed forms |

### Docs

The documentation this deliverable adds or changes:

| Path | Content |
| --- | --- |
| `docs/adr/0009-run-configuration-and-reports.md` | The schema, the layers, the presets, a run and its folder, the results and metrics, compare, Zod, the permissions, the first runs |
| `docs/manual-tests/run-and-compare.md` | The first manual test: seven steps, with pass criteria |
| `docs/requirements.md` | Zod, its version, license and how it arrives |
| `docs/design.md`, `docs/architecture.md`, `docs/README.md` | A run's configuration and folder; `src/model/`, `src/run/`, `configs/`; the term "preset" |
| `docs/plans/2026-11-30-project-plan.md` | Which of the run variables the schema holds now |
| `CLAUDE.md`, `README.md` | The two tasks, the layout, the quick start, the credit to Zod |

## Gotchas worth remembering

- **The estimate that guards the limit goes by assets alone.** A run of 2,000,000 assets with
  20% of nodes offline printed "about 3 s" and took 15.2 s. The crawl's own limits still stop a
  run the estimate missed, but the estimate is not a forecast for a changed fleet.
- **A default has one home, and it is the code.** The schema reads each default from the
  constant the engine uses. A test that resolves an empty configuration back to the three
  constants holds the two together.
- **A schema that defines its own type cannot name that type inside itself.** A list typed by
  the configuration's keys, used inside the schema's own checks, made the type circular.
- **Timers have two types.** `setTimeout` returns a number in Deno and an object where Node's
  types are in scope, which the tests bring in; the deadline holds whatever it returns.
- **A broken barrier does not always hang.** With the fault in place the crawl sometimes ends
  with wrong counts in a second, and sometimes never ends. The deadline covers the second case,
  and the comparison between thread layouts the first.
- **A `|` in a test filter is not "or".** One fault looked uncaught because its filter matched
  no test at all.
- **Tests hold no write grant,** so the code that writes a run takes its writer as an argument.
  That also keeps every write in the two tasks.

## Verification

Commands run on 2026-12-07, Deno 2.9.8 on an M1 Max:

- `deno task lint`: fmt check, `deno lint`, type-check, 320 tests, `lint:docs` and
  `lint:security`.
- `deno task run --preset=target`, once: 403.9 s of 600 s and 13.93 GB of 16 GB; 990,000,000
  of 990,000,000 assets; the completion signal at 2,370 s of virtual time; no disagreement on
  14,303,663 URLs also fetched by text; bytes 0.4 standard errors from the corpus sample. The
  same counts as the four full-scale runs of ADR-0008. Duplicates 0.0035% beside a closed form
  of 0.0056%; shard time without an owner 0.0347% beside 0.0309%.
- `deno task run`, three small runs: the `quick` preset (2.4 s, 1.13 GB), `harsh-churn` with
  `crawlBatchSize` 32 (3.0 s; duplicates 1.2261%), and `configs/example.json` with an override
  (15.2 s). Each passed.
- `deno task compare`, twice: `quick` against the harsh run, and `quick` against `target`.
- **Bad input, each refused before anything ran:** a variable not built yet, a value out of
  range, a misspelled variable, a run name with `..`, a config path outside `configs/`, a run
  estimated past the time limit (2 × 10^9 assets, about 882 s), and a folder that is no run.
- `deno task measure:crawl`, once, on the final build: 4 minutes 43 seconds against an estimate
  of 290 s, and 2.67 GB after its crawls. All 22 crawls passed, all 16 mirror checks held, and
  the crawl table is byte for byte the one Deliverable 7 recorded. That closes Deliverable 7's
  open item, the final build unvalidated at 10^6 assets.
- **Not validated here:**
  - the full-scale run more than once through `deno task run`; the plan allowed two, and one
    ran;
  - any variable but `assetCount` at the target scale;
  - `harsh-churn` above 10^6 assets, where the estimate does not see the churn;
  - a machine other than this one.
- **Each kind of fault turned tests red.** Twelve deliberate faults, each made with an edit and
  taken out again, and one from Deliverable 7:
  1. a range's upper bound not enforced: 2 tests;
  2. unknown variables let through: 4 tests;
  3. a run name of any characters: 2 tests;
  4. a metric with an empty validation: 1 test;
  5. a default in the schema that differs from the code's constant: 4 tests;
  6. the deadline never set: 1 test;
  7. a duration not converted from seconds: 2 tests;
  8. the config file winning over `--set`: 1 test;
  9. a run estimated past the limit not refused: 1 test;
  10. a fourth file written outside the run's folder: 1 test;
  11. a run passing although a metric fails: 1 test;
  12. a change's sign reversed in compare: 1 test, and a second on the report;
  13. Deliverable 7's fault 12, a thread leaving the barrier early: 1 test, in about a second,
      where the tests hung before.
- **docs-review:** five passive constructions and one link to this note before it existed, all
  from the linter, fixed. ADR-0009 said a run "prints every problem it finds"; the task stops at
  the first stage that has problems, so the wording changed (broken). A run of the manual
  test's config step as written checked its time and its output (15.2 s, as the page says).
- **security-audit:**
  - **Permissions:** `run` holds `--allow-read=src,configs --allow-write=runs`; `compare`
    holds `--allow-read=runs --allow-write=runs`. No task holds a network or environment grant,
    and `lint:security` accepts both.
  - **Writes:** the run name and the comparison's folder names go through a pattern before any
    path forms, in the task and again in the library; a test tries `..`, `/` and an absolute
    path. After every run above, `git status` showed nothing under `runs/`.
  - **Input:** an unknown variable, a value out of range and a file that is not one JSON object
    all fail before the run starts. A config file with `__proto__` or `constructor` keys fails
    as unknown variables and changes no object, which a test checks. Nothing in a config file
    runs.
  - **The dependency:** Zod 4.6.7, MIT, from `jsr.io`, built from `colinhacks/zod`; both facts
    read from the package's page. `deno.lock` pins its hash and stays frozen.
  - **Reports:** a run records the operating system, the architecture and the Deno version; a
    test checks that a report holds no home path.
  - **One latent finding, accepted:** a symbolic link placed inside `configs/` could point the
    task at a file elsewhere. Only the machine's owner can place it, and the file would have to
    parse as a JSON object of known variables to get further than an error message.
  - **One accepted risk, as before:** `loopThreads` and `fetchThreads` go up to 64 each, far
    more threads than this machine has cores. Such a run is slow, and the limits stop it.

Checked by hand on 2026-12-08, through [the manual test](../manual-tests/run-and-compare.md):

1. A run's `report.md` reads clearly, and each metric's technique and validation say enough.
2. The comparison reads clearly.
3. ADR-0009 reads as a defensible answer: the flat schema, the refusal of variables not built,
   and `quick` as the run when the command names no preset.
4. The grants on `run` and `compare` in `deno.json`, the new `deno.lock`, and `configs/` as the
   one place for config files are acceptable.
5. The presets are the right three, at the right sizes.
6. After the push, on 2026-12-19, ADR-0009 and the changed docs read well on GitHub.

Still to check by hand: nothing for this deliverable.

## Follow-ups

- **Sweeps and charts,** with the decision they need first: how the 10-minute limit applies to
  a sweep of several runs.
- **An estimate that sees more than the asset count,** so that the task refuses a run made slow
  by churn before it starts, instead of stopping it at the limit.
- **Each new component brings its variables and metrics:** `replicationFactor`, `chunkSize`,
  `smallObjectPackSize`, `serveDuration`, `corruptionRate`, `fidelity`, and the four metrics
  the report shows as not built.
- **`deno task crawl` and `deno task run` do the same crawl** through one function; fold them
  once nothing needs the thread layout and the profile from the command line.
- Still open from Deliverable 7: memory is the thin margin at full scale, 13% in this run.
