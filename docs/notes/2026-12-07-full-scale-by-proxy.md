---
title: "Deliverable 5, full scale by proxy: Delivery Notes"
description: "ADR-0004 decides task D: each measurement runs at full fidelity when a cost model, built on rates measured here, says it fits a 16 GB, 10-minute run, and otherwise uses a proxy validated against full fidelity. A spike validates two proxies at full scale: unreadable chunks by sampling against a scan of 10^9 chunks and exact analysis, and permanent loss by importance sampling against direct simulation. It also found and fixed a churn start that took days to settle."
---

# Deliverable 5, full scale by proxy: Delivery Notes

> Delivery record for Deliverable 5 of the [project plan](../plans/2026-11-30-project-plan.md#order-of-work),
> built to the [full scale by proxy plan](../plans/2026-12-07-full-scale-by-proxy.md).
> [ADR-0004](../adr/0004-full-scale-by-proxy.md) records the decision and the measurements behind
> it.

## Status

**Built, lint passing, checked by hand, committed and pushed** to the public GitHub repo, on the
branch `005-full-scale-by-proxy` (from `main` at `35b0d98`) and on `main`, which fast-forwards to
it.

| Piece | State |
| --- | --- |
| ADR-0004, full scale by proxy | Written, `active`; the budget and the cost model's assumptions labeled unvalidated |
| `src/proxy/`: availability, loss, validation | Done |
| `src/analysis/cost.ts` and `deno task cost` | Done; ADR-0004 carries its tables verbatim, under test |
| `deno task measure:proxy` | Done; three runs at 10^9 chunks, every checkable row passing |
| Churn start in `src/sim/fleet.ts` | Fixed: nodes start in their long-run state; ADR-0002 notes the change |
| Design doc, project plan run variables, docs index, architecture, `CLAUDE.md`, README, TODO | Updated |
| `docs-review` and `security-audit` skills | Run; four docs findings fixed, no security findings |

## Plan summary

Task D decides, for each task C measurement, the technique that produces it at full scale and the
validation that lets its numbers count. Three choices came from the user in plan mode: an ADR on a
tested cost model and one spike; full fidelity wherever the cost model says it fits; and tail
latency in an own log-bucket histogram. Planning moved importance sampling from one instant's
unreadability, where it adds nothing over the exact formula, to permanent loss.

## What shipped

### Code and tests

The Deno sources and their tests:

| Path | Content |
| --- | --- |
| `src/proxy/availability.ts` | placeholder placement by hash, `leadingOffline`, `scanUnreadable` (every k up to 10 in one pass), `sampleUnreadable`, `exactUnreadable`, `countStandardError` |
| `src/proxy/loss.ts` | `emptyReturnRate`, `approximateLossRate`, `directLossRate` (whole lifetimes), `importanceLossRate` (weighted episodes) |
| `src/proxy/validation.ts` | `availabilityRows`, `lossRow`, the settings and the tables; `TOLERANCE` 5 and `MIN_EXPECTED` 10 |
| `src/analysis/cost.ts` | `COST_INPUTS` with `INPUT_NOTES`, `costRows`, `chooseFidelity`, `inputsTable`, `costTable` |
| `src/corpus/hash.ts` | `hash32` split into `hashPrefix` and `hashSlot`, so a chunk's holder draws mix the prefix once; the hash is unchanged |
| `src/sim/fleet.ts` | `residualDowntime` and the long-run start; an optional snapshot hook in `runChurn`; `downtimeSampler` exported |
| `src/tasks/measure_proxy.ts`, `src/tasks/cost.ts` | `deno task measure:proxy` (`--chunks=`, `--snapshots=`, `--samples=`) and `deno task cost`, neither holding any permission |
| `src/proxy/types/`, `src/analysis/types/cost.ts` | the types |
| `test/proxy/`, `test/analysis/cost_test.ts`, `test/sim/fleet_test.ts` | 26 new tests: 16 over availability, loss and validation, 8 over the cost model (one checks ADR-0004 against the task's tables), and 2 over the snapshot hook and the long-run start |

### Docs

The documentation this deliverable adds or changes:

| Path | Content |
| --- | --- |
| `docs/adr/0004-full-scale-by-proxy.md` | The decision: the rule, the cost model, techniques per measurement, read availability, permanent loss, tail latency |
| `docs/adr/0002-simulation-model.md` | The churn start, changed, with what the spike found |
| `docs/design.md` | The "Full scale by proxy" row and the "Simulation limits" row decided; the Simulation section's proxy bullet |
| `docs/plans/2026-11-30-project-plan.md` | `fidelity` (`auto`) and `sliceShare` (0.01) defaults from ADR-0004 |
| `docs/README.md` | Five Terms (cost model, episode, fidelity, importance sampling, snapshot); the plan and the note |

## Gotchas worth remembering

- **The churn start took days to settle.** Each node offline at time 0 drew a fresh offline period,
  but a node offline at a random instant sits partway through a length-biased one, which lasts
  about 9.5 times longer on average at spread 1.5. The fleet's offline share fell to 0.073 within
  six virtual hours and took four to six days to return to 0.1, past the two-day warm-up. The
  spike's snapshots showed it: 0.094 to 0.097 of nodes offline. Starting offline nodes at their
  residual period holds the share at 0.098 to 0.102 from the start; a test checks day one.
- **Importance sampling of one instant is a no-op.** Every hit carries the same weight, so the
  estimate equals the exact formula times a binomial count. Caught in planning.
- **A 5-standard-error check fails on small counts.** At an expected count of 2, Poisson noise
  alone reaches 5 standard errors often enough to fail runs; counts expected below 10 go unchecked
  and rest on exact analysis.
- **Biasing a whole lifetime blows up the weights.** A chunk sees hundreds of returns a year, and
  each unbiased one multiplies the weight; episodes bias only the few returns that matter.

## Verification

Commands run on 2026-12-07, Deno 2.9.8 on an M1 Max:

- `deno task lint`: fmt check (70 files), `deno lint`, type-check, 140 tests (140 passed),
  `lint:docs` with no findings, `lint:security` with no findings.
- `deno task measure:proxy`, three runs at 10^9 chunks, three snapshots and 10^7 sampled chunks a
  snapshot: identical tables (the ones in ADR-0004), every checkable row passing. Scan and exact
  analysis agree within 1.97 standard errors up to k = 8, sample and exact analysis within 2.57 up
  to k = 6, direct simulation and importance sampling within 1.13 at raised rates. Scans ran at
  53.6 to 53.7 million chunks a second, importance sampling at 5.42 to 5.58 million episodes a
  second; a run took 74 seconds and 239 to 241 MB.
- `deno task measure:churn`, three runs after the start fix: offline share 0.1000 (lognormal, 0.0995
  before) and 0.1001 (exponential); 4.62 to 4.76 and 4.92 to 4.96 million events a second.
- **Not validated here:** the target-rate loss figures (no direct run reaches them, and the repair
  delay is a placeholder); batched crawl events; the histogram; slices. The cost model's times are
  estimates from assumed event counts.
- **The snapshot hook costs no measurable throughput:** main's `fleet.ts` and the branch's, run
  alternately five times each, gave 4.59 to 4.67 million events a second for lognormal downtime on
  both, and 5.13 to 5.48 (main) against 5.06 to 5.22 (branch) for exponential, within run-to-run
  noise.
- **Each kind of fault turned tests red:** six deliberate faults, each made with `sed` on a backup
  copy and restored afterwards:
  1. the exact formula drawing with replacement: 1 test;
  2. holder draws allowed to repeat: 1 test;
  3. the importance sample left unweighted: 4 tests;
  4. the cost model counting hours as days: 2 tests, the ADR's table among them;
  5. churn starting on fresh offline periods: 1 test;
  6. a snapshot taken a day late: 1 test, after the first version of that test let it through;
     the test now compares each snapshot with a run that stops at that time.
- **docs-review:** four findings, fixed: ADR-0004's context tables used "SE", "f", "N", "paths" and
  "episodes" before defining them (friction); the target-rate loss rows could read as durability
  results (friction); "10 minutes" stood as the plan's number when the plan says "minutes"
  (polish); one unclear phrase (polish).
- **security-audit:** no findings. The two new tasks hold no permissions; nothing touches the
  network, writes files, runs a process, reads the environment or adds an import;
  `measure:proxy` refuses options that are not positive whole numbers before any work.

Checked by hand (2026-12-07), all four passed:

1. ADR-0004's tables read as a defensible answer for each measurement.
2. The design doc's changed rows and bullet read clearly.
3. ADR-0002's note on the churn start reads correctly.
4. After the push, the ADR and the design doc read well on GitHub.

Still to check by hand: nothing for this deliverable.

## Follow-ups

- The crawler's deliverable validates batched link messages against one message per link at 10^7
  assets, and measures the events per fetch the cost model assumes.
- The serve path's deliverable builds the log-bucket histogram and validates it against sorted
  latencies.
- The placement and redundancy ADRs replace the placeholder placement and repair, and the spike
  reruns with them.
