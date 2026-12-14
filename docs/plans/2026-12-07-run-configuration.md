# Plan: Deliverable 8, run configuration, the run folder and compare

> **Status:** approved 2026-12-07; in progress on the branch `008-run-configuration`. Edited in
> place until pushed, per [working-together.md](../rules/working-together.md).

## Context

The crawl runs at full scale inside its limits
([Deliverable 7](2026-12-07-crawl-at-full-scale.md),
[ADR-0008](../adr/0008-crawl-at-full-scale.md)), but nothing lets a person change a run variable,
keep a run's results, or set two runs side by side. The defaults live in three code constants
(`DEFAULT_CORPUS`, `DEFAULT_FLEET`, `DEFAULT_CRAWL`), the only knobs are `--assets=` and the
thread counts, and results exist only as text on the terminal.

The project plan's section
[Run variables, reports, and comparison](2026-11-30-project-plan.md#run-variables-reports-and-comparison)
asks for four things: one schema for the run variables; a folder per run; a comparison of runs;
and sweeps with charts.

### Decisions made (2026-12-07)

- **This deliverable builds the first three.** Sweeps and charts come later, as their own
  deliverable, where the 10-minute limit on a sweep of several runs gets decided first.
- **Zod 4** (`jsr:@zod/zod@4`, MIT) joins as the project's first dependency, as the project plan
  and [toolchain.md](../rules/toolchain.md) already name it. The user gave the go-ahead.
- **The hole in the hard limit closes here:** loop threads stuck at the barrier never reach the
  wall-limit check (Deliverable 7's fault 12).
- Standing: no run over 10 minutes or 16 GB, and a task refuses a run it expects to pass that;
  writes only under `runs/`; no network grant on any task.
- Branch `008-run-configuration`, from `main` at `1b27b2c`.

## Deliverables

- ADR-0009, run configuration and reports.
- `deno task run` and `deno task compare`, with the schema, the presets and the run folder.
- A manual test, `docs/manual-tests/run-and-compare.md`.
- The delivery note, `docs/notes/2026-12-07-run-configuration.md`.

## The design

### The limit that no run can skip

This comes first, so it covers every later run:

- `src/crawl/windowed.ts` gains a timer on the calling thread. When the loop threads have not
  answered by the wall limit plus a short grace, `runWindowed` terminates every thread and
  rejects. A normal end clears the timer.
- The windowed tests get a finite wall limit, so a stuck barrier fails a test in seconds.
  Deliverable 7's fault 12 runs again and must turn a test red.

### One schema for the run variables

`src/model/schemas.ts`, with the types it infers in `src/model/types/schemas.ts`:

- A strict, flat Zod object under the project plan's names: the fleet's, the corpus's, the
  crawl's (`frontierShards`, `crawlBatchSize`, `batchLease`, `shardLease`,
  `coordinationGroupSize`, `snapshotInterval`, `crawlDepthLimit`, `crawlDisallow`) and the run's
  (`seed`, `sliceShare`, `loopThreads`, `fetchThreads`).
- Each variable has a unit, a range and a default. A config file states durations in seconds;
  the code turns them into virtual microseconds. The defaults come from the three existing
  constants, and a test holds them equal.
- The schema holds only variables that built code reads. `replicationFactor`, `chunkSize`,
  `smallObjectPackSize`, `serveDuration`, `corruptionRate` and `fidelity` arrive with their ADRs;
  until then, naming one fails as "not built yet".
- An unknown name or a value out of range fails before the run starts, naming the variable.

### Presets, config files and overrides

`src/run/config.ts` and `src/run/presets.ts`:

- Layers, later ones winning: defaults, `--preset=`, `--config=configs/<file>.json`, then any
  number of `--set name=value`.
- Presets: `target` (every default: 10^9 assets, about 7.5 minutes and 14 GB), `quick` (10^6
  assets on the full fleet, a few seconds), `harsh-churn` (as `quick`, with nodes offline 1
  minute on average).
- `deno task run` with no preset runs `quick`. The full-scale run starts only on request, with
  `--preset=target`.
- `resolve` turns the flat variables into the `CorpusConfig`, `FleetConfig` and `CrawlConfig`
  the engine takes. One `seed` feeds both corpus and fleet.

### The run and its folder

`src/run/run.ts`, `src/run/results.ts`, `src/run/report.ts` and `src/tasks/run.ts`:

- `deno task run` prints what differs from the defaults and its estimate, refuses to start past
  10 minutes or 16 GB, runs the crawl through `runFullScale` (`src/crawl/full_scale.ts`, which
  learns to take a resolved configuration), then writes `runs/<YYYYMMDD-HHMMSS>-<name>/` with
  `config.json` (every variable, defaults filled in), `results.json` (which its own Zod schema
  validates) and `report.md`.
- `--name=` sets the run name, by default the preset's. The code checks it against
  `^[a-z0-9][a-z0-9-]{0,40}$` before it writes anything.
- `results.json` holds the metrics, the crawl's counts, the limits and the run's own cost (wall
  time, highest resident memory, events). Each metric carries its value, unit, goal, verdict
  (`pass`, `fail`, `reported` or `not built`), technique and validation, and a closed-form
  estimate where one exists.
- Metrics now: crawl completeness, the completion signal, duplicate fetches, disagreements
  between the id path and the text path, and bytes fetched against the corpus sample.
  Durability, recovery time, read availability and tail latency appear as `not built`, so the
  report shows the whole of task C.
- Two closed forms from [ADR-0005](../adr/0005-frontier-and-seen-set.md#why-not-exactly-once)
  become functions in `src/analysis/estimates.ts`: duplicates, and shard time without an owner,
  at a given churn. Each sits beside its metric.
- `report.md` holds the configuration with what differs from the defaults marked, the metrics
  table, the crawl's tables (`crawlTable`, `effortTable`, `limitsTable` and `checksTable`,
  reused), and the run's cost.
- The same configuration and seed give the same metrics and counts; only the cost varies.

### Compare

`src/run/compare.ts` and `src/tasks/compare.ts`: `deno task compare <run> <run> ...` takes run
folder names under `runs/`, reads each `config.json` and `results.json` through the schemas,
and prints and writes `runs/<time>-compare/report.md`: the variables that differ, then each
metric side by side with its change from the first run.

### Tasks and permissions

The grants the two new tasks hold in `deno.json`:

| Task | Grant |
| --- | --- |
| `run` | `--allow-read=src,configs --allow-write=runs` |
| `compare` | `--allow-read=runs --allow-write=runs` |

- A config file sits in `configs/`, the only place the read grant reaches. `configs/` gets one
  committed example.
- `deno task crawl` stays, the limit check that writes nothing; `run` uses the same code path.
- Library code takes its reader and writer as arguments, so tests, which hold no write
  permission, run against memory.

### Zod

- The import is `jsr:@zod/zod@4` by its full specifier: the repo allows no import map, and
  `lint:security` already accepts this one import.
- One network use, by Deno itself: the first type-check downloads Zod from jsr.io and writes
  `deno.lock`, committed and frozen from then on. No task gains a network grant.

## Tests

- The schema: defaults equal the code constants; each range rejects with the variable named;
  the schema refuses an unknown name and one not built yet; durations convert.
- The layers: preset, file, then `--set`, in that order; `--set` parsing; every preset valid.
- The run name: names the check takes and refuses, `..`, `/` and an absolute path among them.
- Results: a round trip through the schema; a technique and a validation on every metric; the
  same metrics from two small runs.
- The report: differences from the defaults marked; a failing metric shown as a failure.
- Compare: the variables that differ; the changes; a folder that is no run refused.
- The writer: exactly three files under the run's folder.
- The deadline: a crawl whose threads never answer stops, and says so.
- The estimate: a configuration estimated past a limit does not start.

## The runs

Approval of this plan approved these runs. Each prints its estimate first, and none may pass 10
minutes or 16 GB:

| Run | Expected |
| --- | --- |
| `deno task lint`, as often as needed | about 1.5 minutes |
| `deno task run` (the `quick` preset) and `--preset=harsh-churn`, as often as needed | a few seconds each, under 3 GB |
| `deno task run --preset=target`, up to two times | about 7.5 minutes and 14 GB each |
| `deno task compare` | under a second |
| `deno task measure:crawl`, once, on the final build | about 5 minutes, under 3 GB |

The last run also closes Deliverable 7's open item, the final build unvalidated at 10^6 assets.

## Docs

- ADR-0009: the schema as the one source of the variables, the layers, the presets, the run
  folder, the shape of the results, and Zod as the first dependency (license, alternatives).
- `docs/requirements.md` (Zod and `deno.lock`), `docs/design.md` ("Every run"), the project
  plan's run variables (which exist now), `docs/architecture.md` (`src/model/`, `src/run/`),
  `CLAUDE.md` (tasks, layout), the README's quick start, Terms, TODO.
- The manual test: a quick run, its report, a run with `--set`, a compare, and bad input refused
  (an unknown variable, a value out of range, a run name with `..`).
- This plan and the delivery note.

## Verification

- `deno task lint` passes.
- Deliberate faults turn tests red: a range not enforced, an unknown variable let through, a
  run name that escapes `runs/`, a metric with no validation, a changed default the schema does
  not follow, the deadline removed, and Deliverable 7's fault 12.
- The runs above: a `quick` run and a changed run compare as expected; one `target` run writes
  a full-scale report inside both limits with every check passing.
- The `docs-review` and `security-audit` passes: new permissions, the first dependency, the
  first task that writes files.
- To check by hand, through the manual test: the report reads clearly; the write grant and the
  lockfile are acceptable; ADR-0009 reads as a defensible answer.

## Order of work

1. Create `008-run-configuration` from `main`; save this plan; link it; add the tasks to
   `TODO.md`.
2. The deadline in `runWindowed`, its test, and fault 12 again.
3. Zod: the one download, `deno.lock`, the requirements row.
4. The schema, presets, layers and `resolve`, with tests.
5. `runFullScale` on a resolved configuration; results, report and the writer; `deno task run`.
6. Compare and its task.
7. The runs: `quick`, `harsh-churn`, a compare, `measure:crawl` once, then `target`.
8. ADR-0009 and the other docs; the manual test.
9. `deno task lint`; the `docs-review` and `security-audit` skills; the fault pass; fix findings.
10. Write the delivery note; stop and report what to check by hand.
11. On request: commit on `008-run-configuration`, fast-forward `main`, push both; then a
    closing commit after the GitHub check.
