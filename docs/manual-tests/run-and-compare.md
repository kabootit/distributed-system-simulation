---
type: manual-test
title: "Run and compare"
description: "Run the simulation with a preset, a config file and overrides, read the run's folder, compare two runs, and confirm that bad input fails before anything runs."
duration: "about 5 minutes, with a few seconds of waiting; step 7, the full-scale run, is optional and adds about 8 minutes of waiting"
---

# Manual test: Run and compare

This run shows that a person can change the simulation's variables without editing code, gets
each run's configuration, results and report back in a folder, and can set runs side by side. It
also shows that input the schema does not accept stops a run before it starts
([ADR-0009](../adr/0009-run-configuration-and-reports.md)).

## Before you start

- The working tree on the branch under test, with `deno task doctor` passing.
- About 3 GB of free memory for steps 1 to 6, and 16 GB for step 7.
- About 5 minutes. Each run in steps 1 to 4 takes a few seconds; step 7 takes about 7.5 minutes
  and is optional.
- Git ignores `runs/`, so nothing here changes the repository.

## Steps

1. **A quick run** (a few seconds). It shows the defaults, the estimate and the folder:

   ```sh
   deno task run
   ```

   The task prints one changed variable (`assetCount`), its expected time and memory, a metrics
   table, and the folder it wrote. Note the folder's name.

2. **Read the folder** (2 minutes). Open the three files in the folder from step 1:

   ```sh
   ls runs/
   ```

   `config.json` holds every variable. `results.json` holds the metrics, the crawl's counts and
   the cost. `report.md` has the sections Configuration, Metrics, Limits, The crawl and Cost.

3. **A run with a preset and an override** (a few seconds). It shows the layers:

   ```sh
   deno task run --preset=harsh-churn --set crawlBatchSize=32 --name=harsh-small
   ```

   The task prints three changed variables. Note the folder's name.

4. **A run from a config file** (about 15 seconds). It shows the file layer under an override:

   ```sh
   deno task run --config=configs/example.json --set assetCount=2000000 --name=from-file
   ```

   The task prints `assetCount` as 2000000, not the file's 5000000, with the file's
   `offlineFraction` and `crawlBatchSize`.

5. **Compare** (under a second). Use the folder names from steps 1 and 3:

   ```sh
   deno task compare <folder from step 1> <folder from step 3>
   ```

   The task prints the variables that differ, each metric in both runs with its change, and the
   cost, and names the `report.md` it wrote.

6. **Bad input** (1 minute). Each command must fail at once, with one line that names the
   problem, and write nothing:

   ```sh
   deno task run --set replicationFactor=3
   deno task run --set offlineFraction=2
   deno task run --set nodeCont=5
   deno task run --name=../escape
   deno task run --config=../deno.json
   deno task run --preset=target --set assetCount=2000000000
   deno task compare <folder from step 1> ../../etc
   ```

7. **Optional: the full-scale run** (about 7.5 minutes, about 14 GB). Only when the full-scale
   report itself is under test:

   ```sh
   deno task run --preset=target
   ```

   The task prints "Every variable is at its default" and an estimate of about 442 s and 14 GB.

## What to watch for

- A run that prints no estimate before it starts, or starts when its estimate passes 600 s or
  16 GB: stop it and report the command.
- A run that passes 10 minutes: stop it. It should have stopped itself.
- Any file written outside `runs/`. `git status` must show nothing new after the test.
- A bad-input command in step 6 that starts a crawl or creates a folder.
- A report whose metric has an empty technique or validation.

## Pass criteria

Read each run's `report.md` under `runs/`, and the output of steps 5 and 6:

| Step | What must appear |
| --- | --- |
| 1 | "Result: pass"; a folder `runs/<time>-quick/` with exactly `config.json`, `results.json` and `report.md` |
| 2 | In `report.md`: crawl completeness 100%, pass; the completion signal, pass; 0 disagreements, pass; bytes fetched, pass; four metrics marked not built. In `config.json`: `assetCount` 1000000 and every other variable |
| 3 | Three changed variables; duplicate fetches above 0%, reported; "Result: pass" |
| 4 | `assetCount` 2000000, `offlineFraction` 0.2, `crawlBatchSize` 32 in the folder's `config.json` |
| 5 | `offlineDuration` and `crawlBatchSize` under "Variables that differ"; a change in points beside the duplicates of the second run |
| 6 | Seven failures, each naming its variable, option or folder; `ls runs/` shows no new folder |
| 7, if run | Wall time under 600 s and memory under 16 GB, both pass; 990,000,000 of 990,000,000 assets; "Result: pass" |

## Runs

One row per execution:

| Date | Commit | Result | Delivery note |
| --- | --- | --- | --- |
