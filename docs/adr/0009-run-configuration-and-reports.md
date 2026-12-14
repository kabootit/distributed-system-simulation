---
type: ADR
id: "0009"
title: "Run configuration and reports: one schema, layered settings, a folder per run"
description: "One Zod schema holds every run variable that built code reads, with its range and its default taken from the code's own constants. A run's configuration comes from a preset, a config file and --set overrides, in that order. Each run writes a folder under runs/ with its resolved configuration, its results and a report in which every number names its technique and validation, and deno task compare sets runs side by side. Zod 4 is the project's first dependency."
status: active
date: 2026-12-07
---

# ADR-0009: Run configuration and reports: one schema, layered settings, a folder per run

**Status:** Active · **Date:** 2026-12-07

## References

- [Project plan, run variables, reports, and comparison](../plans/2026-11-30-project-plan.md#run-variables-reports-and-comparison):
  the variables and what a run must write. This ADR decides how.
- [Deliverable plan](../plans/2026-12-07-run-configuration.md) and
  [delivery note](../notes/2026-12-07-run-configuration.md).
- [verify-derived-values.md](../rules/verify-derived-values.md): every reported number names its
  technique and validation. The results' shape enforces it.
- [security-first.md](../rules/security-first.md) and [toolchain.md](../rules/toolchain.md): fail
  closed on input, write only under `runs/`, and Zod as the one source of data shapes.
- [ADR-0008](0008-crawl-at-full-scale.md): the crawl a run executes, and the limits on every run.
  [ADR-0004](0004-full-scale-by-proxy.md): `sliceShare`, and `fidelity`, which no code reads yet.

## Context

Until this ADR the run variables lived in three code constants (`DEFAULT_CORPUS`,
`DEFAULT_FLEET`, `DEFAULT_CRAWL`). A person could change the number of assets and the thread
counts from the command line and nothing else, and a run's results existed only as text on a
terminal. The project plan asks for more: every core variable adjusts per run, every run writes
a report, and runs with different variables compare side by side.

The user chose the scope in plan mode: the configuration, the run folder and the comparison now;
sweeps over a variable and charts later, as their own deliverable, because a sweep is several
runs and the limit of 10 minutes on a run needs a decision for it first. The user also gave the
go-ahead for Zod 4, which the project plan and the toolchain rule had named from the start.

Only the crawl exists so far. The store, the serve path and the repair loop will each add
variables and metrics, so the shapes decided here have to take new entries without a redesign.

## Decision

**One Zod schema holds every run variable that built code reads, with its range and its default.
A run's configuration is the defaults, then a preset, then a config file, then `--set`
overrides. Each run writes `runs/<time>-<name>/` with `config.json`, `results.json` and
`report.md`, and every number in the results carries its goal, technique and validation.**

### The schema

- `src/model/schemas.ts` holds one strict, flat object under the project plan's names:
  `nodeCount`, `offlineFraction`, `assetCount`, `frontierShards`, `crawlBatchSize` and the rest.
  Each variable has a type and a range.
- **A default has one home.** The schema takes each default from the constant the engine
  already uses, so the schema and the code cannot drift, and a test resolves the defaults back
  to the three constants.
- A config file states a duration in seconds (`offlineDuration`, `batchLease`, `shardLease`,
  `snapshotInterval`). `resolve` (`src/run/config.ts`) turns the flat variables into the
  `CorpusConfig`, `FleetConfig` and `CrawlConfig` the engine takes, with durations in virtual
  microseconds and one `seed` for corpus and fleet.
- **The schema holds only variables that built code reads.** `replicationFactor`, `chunkSize`,
  `smallObjectPackSize`, `serveDuration`, `corruptionRate` and `fidelity` are not in it. A
  configuration that names one fails with "not built yet". Each joins with the ADR that decides
  it. A variable that the schema took and nothing read would be a setting that silently does
  nothing.
- The schema checks some variables together: the five kinds' shares add up to 1, the smallest
  file is no larger than the largest, and the four mess shares leave room for real links.
- An unknown name or a value out of range fails before the run starts, and the message names
  the variable. Every problem prints at once.

### Layers

Later layers win:

1. the defaults;
2. a preset, `--preset=target`, `quick` or `harsh-churn`;
3. a config file, `--config=configs/<file>.json`: one JSON object of variables;
4. overrides, `--set name=value`, any number of times, in the order given. A dotted name reaches
   into a nested variable: `--set fileSizeDistribution.image.medianSize=20000`.

A config file sits directly in `configs/`. The task's read grant reaches nowhere else, and the
code checks the path before it reads. JSON is data: nothing in a config file runs.

### Presets

The presets are code (`src/run/presets.ts`), so a test checks each against the schema:

| Preset | What it changes | What it is for |
| --- | --- | --- |
| `target` | nothing | the target scale: 10^9 assets on 100,000 nodes, about 7.5 minutes and 14 GB |
| `quick` | `assetCount` 1,000,000 | a run of a few seconds on the full fleet |
| `harsh-churn` | `assetCount` 1,000,000; `offlineDuration` 60 s | as `quick`, with nodes offline 1 minute on average and online 9 |

`deno task run` with no preset runs `quick`. The full-scale run starts only on request, with
`--preset=target`.

### A run

`deno task run` does these in order, and stops at the first that fails:

1. Reads the command line, the config file and the layers, and prints the problems it finds.
2. Prints what the run changes from the defaults, and its expected time and memory.
3. Refuses to start a run the estimate puts past 10 minutes or 16 GB. The estimate goes by the
   number of assets alone; the crawl's own limits stop a run that the estimate missed.
4. Runs the crawl on the windowed engine ([ADR-0008](0008-crawl-at-full-scale.md)).
5. Writes the run's folder, prints the metrics, and exits 0 only when no metric fails.

### The run folder

`runs/<YYYYMMDD-HHMMSS>-<name>/`, with the time in UTC so folders sort by time:

| File | Holds |
| --- | --- |
| `config.json` | every run variable as the run resolved it, defaults filled in |
| `results.json` | the metrics, the crawl's counts, the limits and the run's cost, checked by its own schema before the run writes it |
| `report.md` | the same for a reader: what the run changed, each metric against its goal, the limits, the crawl's tables, the cost |

- The name comes from `--name=`, or the preset. It must match `^[a-z0-9][a-z0-9-]{0,40}$`, and
  the code checks it before it writes anything, so no name can point a write outside `runs/`.
- The same configuration and seed give the same metrics and counts. The cost (wall time,
  memory, the simulation's events) is the machine's and varies; the results keep it apart.
- The results record the operating system, the processor architecture and the Deno version, and
  nothing else about the machine.

### Results and metrics

Each metric in `results.json` has an id, a label, a value and unit, a goal, a verdict, a
technique, a validation, and a closed-form estimate where one exists. The schema refuses a
metric with an empty technique or validation, so a number cannot reach a report without them.

The verdicts:

| Verdict | Means |
| --- | --- |
| `pass`, `fail` | the metric has a goal, and met it or did not |
| `reported` | the metric has no goal to meet; the run states it |
| `notBuilt` | no code measures the metric yet |

The metrics a run reports now, and where each stands:

| Metric | Goal | Closed-form estimate beside it |
| --- | --- | --- |
| Crawl completeness | every reachable asset | none |
| Completion signal | a signal, with nothing pending or leased | none |
| Dedup: fetches beyond one per URL | none; reported | a full batch's duration over a node's mean online period |
| URLs where the id path and the text path disagree | 0 | none |
| Bytes fetched | within 5 standard errors of the corpus sample | the sample's estimate |
| Shard time without an owner | none; reported | the lease plus the rebuild, over a node's mean online period |
| Durability, recovery time, read availability, read tail latency | set by their ADRs | not built |

A run passes when no metric fails and the crawl stopped at neither limit. The four metrics not
built appear in every report as such, so a reader sees what the system does not measure yet.

### Compare

`deno task compare <run> <run> ...` takes two or more run folder names, reads each run back
through the same two schemas, and prints and writes `runs/<time>-compare/report.md`: the
variables on which the runs do not all agree, each metric in every run with its change from the
first run, and each run's cost. A share's change is in points; any other, in percent. A folder
that is no run, or whose files the schemas refuse, stops the comparison.

### Zod

- Zod 4 (`jsr:@zod/zod@4`, MIT) is the project's first dependency. `deno.lock`, committed and
  frozen, pins version 4.6.7 and its hash, so a download that differs fails.
- The import is by full specifier in `src/model/schemas.ts` and its types file. The repo allows
  no import map, and `lint:security` accepts this one remote import.
- Deno downloads Zod once, from jsr.io, into its own cache. No task holds a network grant.

### Permissions

The grants the two tasks hold, each scoped:

| Task | Grant | Why |
| --- | --- | --- |
| `run` | `--allow-read=src,configs --allow-write=runs` | worker threads load their modules from `src`; config files sit in `configs`; the run folder goes under `runs` |
| `compare` | `--allow-read=runs --allow-write=runs` | it reads run folders and writes its report beside them |

Library code never touches the disk on its own: `writeRun` takes the functions that write, so
the tests, which hold no write grant, run it against memory.

### The first runs

`deno task run` on 2026-12-07, seed 1, on an Apple M1 Max with Deno 2.9.8. Every run finished
every reachable asset, got its completion signal, and found no disagreement between the id path
and the text path:

| Run | What it changed | Wall time | Highest resident memory | Duplicate fetches | Shard time without an owner |
| --- | --- | --- | --- | --- | --- |
| `--preset=target` | nothing | 403.9 s | 13.93 GB | 0.0035% | 0.0347% |
| the `quick` preset | `assetCount` 10^6 | 2.4 s | 1.13 GB | 0% | 0% |
| `--preset=harsh-churn --set crawlBatchSize=32` | `assetCount` 10^6, `offlineDuration` 60 s, `crawlBatchSize` 32 | 3.0 s | 1.16 GB | 1.2261% | 4.1798% |
| `--config=configs/example.json --set assetCount=2000000` | `assetCount` 2 × 10^6, `offlineFraction` 0.2, `crawlBatchSize` 32 | 15.2 s | 1.17 GB | 0.0398% | 6.7177% |

- The `target` run counted the same crawl as the four runs of
  [ADR-0008](0008-crawl-at-full-scale.md#the-runs-at-109-assets): 1,429,906,071 fetches, 49,426
  of them duplicates. Its closed forms sit beside it in the report: 0.0056% for duplicates and
  0.0309% for shard time without an owner.
- The last run shows the estimate's limit: it printed "about 3 s", by the number of assets
  alone, and took 15.2 s with twice the churn.
- `deno task compare` of the first two rows prints one variable that differs, `assetCount`, and
  each metric's change.

## Options considered

- **One flat schema under the plan's names** (chosen). **A nested schema that mirrors the code's
  three configuration types:** not taken; the docs, the plan and `--set` all use the plan's
  names, and the code's field names (`shards`, `batchSize`) are an internal matter.
- **Zod** (chosen): types, ranges, defaults and error paths from one declaration, already named
  by the plan and the toolchain rule. **Hand-written checks:** not taken; about forty variables
  and two output shapes would each need a type, a check and a default kept in step by hand.
  **JSON Schema with a validator library:** not taken; a dependency as well, with the types
  written a second time.
- **Defaults from the code's constants** (chosen). **Defaults stated in the schema, with the
  constants derived from it:** not taken now; every engine module would then import the schema
  and Zod.
- **JSON config files** (chosen): Deno parses JSON itself, and JSON cannot carry code. **A
  TypeScript config file:** not taken; it would run. **TOML or YAML:** not taken; a parser to
  add for no gain at this size. **Environment variables:** not taken; no task holds an
  environment grant, and a variable set in a shell profile is easy to forget.
- **Presets in code** (chosen). **Presets as files in `configs/`:** not taken; a preset in code
  fails the tests when the schema changes under it.
- **`quick` when a run names no preset** (chosen). **`target` by default:** not taken; a full-scale
  run takes most of the machine for minutes and starts only on request.
- **A folder named by time and run name** (chosen). **A folder named by a hash of the
  configuration:** not taken; it would not sort, and two runs of one configuration would
  collide.
- **Variables for parts not built yet, accepted and ignored:** not taken; see
  [The schema](#the-schema).
- **`deno task crawl` folded into `deno task run`:** not taken yet; `crawl` writes nothing and
  exposes the thread layout and the profile, which the measurements in ADR-0008 use. Both go
  through one function, `runFullScale`.

## Consequences

- A person can change any variable the built parts read, without editing code, and gets the
  resolved configuration back with the results.
- Every number in a report names its technique and validation, because the schema will not
  write one that does not.
- A new component adds its variables to the schema and its metrics to the list; the report and
  the comparison pick them up with no change.
- The project has a dependency and a lockfile. A Zod release that breaks the schema shows up
  only when someone raises the pinned version on purpose.
- The estimate that guards the limit goes by assets alone. A run that is slow for another
  reason, harsh churn at a large scale for one, starts and then stops at the limit.
- Sweeps and charts are still to come, with the decision on how the limit applies to a sweep.
- Re-evaluate if the flat namespace grows hard to read as components join (group it then), or
  if runs need settings that are not data, which JSON cannot hold.
