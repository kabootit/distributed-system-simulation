---
title: "Deliverable 3, the simulation model: Delivery Notes"
description: "ADR-0002 decides the simulation model (task A): one deterministic discrete-event loop in virtual microseconds, a fleet in typed arrays, renewal churn with lognormal downtime and a small share of empty returns. A spike built that core and measured it at 100,000 nodes: about 4.7 to 5.4 million churn events a second and 50 bytes a node."
---

# Deliverable 3, the simulation model: Delivery Notes

> Delivery record for Deliverable 3 of the [project plan](../plans/2026-11-30-project-plan.md#order-of-work),
> built to the [simulation model plan](../plans/2026-11-30-simulation-model.md).
> [ADR-0002](../adr/0002-simulation-model.md) records the decision and the measurements behind it.

## Status

**Built, lint passing, checked by hand, committed and pushed** to the public GitHub repo, on the
branch `003-simulation-model` (from `main` at `4629e73`) and on `main`, which fast-forwards to it.

| Piece | State |
| --- | --- |
| ADR-0002, the simulation model | Written, `active`; its defaults labeled unvalidated |
| The spike: `src/sim/` random streams, event queue, fleet and churn | Done; it stays as the simulation's first code |
| `deno task measure:churn` | Done; run four times, results in the ADR |
| Design doc, project plan run variables, docs index, architecture, `CLAUDE.md`, README, TODO | Updated |
| `docs-review` and `security-audit` skills | Run; three docs findings and one latent security finding, all fixed |

## Plan summary

Task A decides how the simulation keeps time, holds node state, churns nodes and models messages,
before any crawl logic depends on those choices. The deliverable built the core the decision rests
on and measured it on this machine, so the ADR cites throughput and memory instead of guessing them.
Three choices came from the user in plan mode: a measured spike, returns mostly intact with a share
coming back empty, and heavy-tailed downtime with an exponential preset.

## What shipped

### Code and tests

The Deno sources and their tests:

| Path | Content |
| --- | --- |
| `src/sim/random.ts` | `splitmix32` seeding, `xoshiro128ss`, `createStream` (one stream per purpose from the run seed), `exponential`, `standardNormal`, `lognormal` (mean held fixed whatever the spread) |
| `src/sim/event_queue.ts` | `EventQueue`: a binary min-heap over parallel typed arrays, ordered by time then insertion, growable, no allocation per event |
| `src/sim/fleet.ts` | `DEFAULT_FLEET` (ADR-0002's defaults), `createFleet` (capacities scaled to the exact fleet total), `runChurn` (the alternating renewal process, with warm-up), `meanOnline`, `fleetBytes` |
| `src/sim/types/` | `random.ts`, `event_queue.ts`, `fleet.ts`: `RandomStream`, `StreamName`, `QueuedEvent`, `FleetConfig`, `Fleet`, `ChurnStats`, `DowntimeDistribution`, `ChurnEvent` |
| `src/tasks/measure_churn.ts` | `deno task measure:churn`, with no permissions |
| `test/sim/` | 20 tests: hand-worked xoshiro128** outputs, stream determinism, sampler means and medians, heap order, ties, growth, capacity total, offline share, determinism, empty returns |
| `src/lint/security.ts`, `test/lint/security_test.ts` | Two new permission rules, each with probes: no task may hold `--allow-net`, and write grants may name only `runs` or `build` |

### Docs

The documentation this deliverable adds or changes:

| Path | Content |
| --- | --- |
| `docs/adr/0002-simulation-model.md` | The decision: time, determinism, node state, churn, returning nodes, storage spread, network, corruption, defaults, the measurements |
| `docs/design.md` | The "A returning node's data" and "Simulation model" rows decided; the intro, the repair loop's grace period, the estimates' caveat and the Simulation section updated |
| `docs/plans/2026-11-30-project-plan.md` | Run variable defaults from ADR-0002, and three new variables: `offlineDistribution`, `offlineSpread`, `returnEmptyShare` |
| `docs/rules/security-first.md`, `.claude/skills/security-audit/SKILL.md` | The two new permission rules |
| `docs/README.md` | Three Terms (generation, renewal process, stream); the plan and the note |

## Gotchas worth remembering

- **A destructuring swap allocates.** `[a[i], a[j]] = [a[j], a[i]]` builds an array per call; in
  the heap's sift loops, plain temporaries replace it before the measurement ran.
- **A fresh start biases the first days.** Every node begins a full period at time 0, not a
  partway-through one, so the offline share counts node-time only after a warm-up (two days).
- **The lognormal mean converges slowly at a wide spread.** At spread 1.5, 200,000 draws hold the
  mean within 3%, not 1%; the test states the wider tolerance and why.
- **An inline intersection type slipped in.** `runChurn` first returned `ChurnStats & { queueBytes:
  number }`, which the types rule forbids; `queueBytes` moved into `ChurnStats`.
- **A count in a doc went stale with a rerun.** The ADR first said three runs; the measuring task
  gained a column and ran a fourth time, which docs-review caught.

## Verification

Commands run on 2026-11-30, Deno 2.9.8 on an M1 Max:

- `deno task lint`: fmt check (35 files), `deno lint`, type-check, 84 tests (84 passed),
  `lint:docs` with no findings, `lint:security` with no findings.
- `deno task measure:churn`, four runs: identical events, offline shares (0.0995 lognormal, 0.1001
  exponential), empty returns and nodes under 100 MB (763) each time; throughput between 4.71 and
  4.83 million events a second (lognormal) and 5.35 and 5.38 million (exponential); 50 state bytes a
  node; resident memory 41 to 56 MB.
- **Each new test failed on a wrong value:** four deliberate faults, each made with `sed` on a
  backup copy and restored afterwards, turned two or three tests red apiece:
  1. exponential samples 10% short;
  2. lognormal without its mean correction;
  3. ties in the queue broken backwards;
  4. the wrong online period.
- **The two new permission rules** fail on their probes (a network grant scoped to one host; write
  grants to `.`, `docs`, `/tmp`, `runs/../src` and `runs/x`) and pass on the repo's tasks.
- **docs-review:** three findings, fixed: the ADR's run count (broken), `offlineSpread` unnamed in
  the docs (friction), and the measurement table's columns explained only later (polish).
- **security-audit:** one latent finding, fixed: the network and write rules for simulation tasks
  existed only in prose until `lint:security` gained them. Nothing else: no task holds a permission
  it does not need, nothing touches the network, writes files or runs a process, and history holds
  no attribution, private email, `runs/`, `build/` or `.vscode/`.

Checked by hand (2026-11-30), all three passed:

1. The ADR's defaults read as reasonable for consumer devices.
2. The design doc's two decided rows, its intro and its Simulation section read clearly.
3. After the push, the ADR and the design doc read well on GitHub.

Still to check by hand: nothing for this deliverable.

After the push, a reread of `docs/architecture.md` found two stale lines, fixed in the closing
commit: its last paragraph said the first data shape would bring Zod, though this deliverable's
in-process shapes are plain TypeScript types (Zod belongs at the boundary for outside data), and its
list of structure rules lacked the one for typed object constants, added in Deliverable 2.

## Follow-ups

- Task B, the corpus generator, as its own deliverable and ADR.
- The network model in ADR-0002 waits for the first protocol that sends messages; task D measures
  throughput again then, since message events cost more than churn events.
- The redundancy ADR sets the repair loop's grace period against ADR-0002's downtime.
