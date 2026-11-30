# Plan: Deliverable 3, the simulation model (task A)

> **Status:** approved 2026-11-30; in progress on the branch `003-simulation-model`
> ([delivery note](../notes/2026-11-30-simulation-model.md)). Edited in place until pushed, per
> [working-together.md](../rules/working-together.md).

## Context

The [project plan](2026-11-30-project-plan.md#order-of-work), item 2, decides the simulation model
(task A) as an ADR before any crawl logic: discrete-event or scaled real time, the per-node state,
the network and message model, and how nodes churn. The [design doc](../design.md#decisions-at-a-glance)
shows "Simulation model" and "A returning node's data" as open, for the task A ADR to decide. This
deliverable decides them, grounded in a spike measured on this M1 Max, per the rule to test tool
behavior before designing on it.

### Decisions made (2026-11-30)

- **ADR plus a measured spike:** the ADR cites measured event throughput and memory per node, not
  guesses.
- **Returns mostly intact, some empty:** a new run variable, `returnEmptyShare`, gives the share of
  returns that come back with no data (a wiped or replaced device). Its default is small and
  nonzero, so the simulation actually tests durability and repair; 0 reproduces the plan's premise.
- **Heavy-tailed downtime by default, exponential as a preset:** offline durations follow a
  lognormal distribution (many short absences, a few long ones); an `exponential` preset agrees
  with the closed-form estimates by construction, for validation.
- Branch `003-simulation-model`, from `main` at `4629e73`.

## Deliverables

The files this deliverable adds or changes:

| Path | What |
| --- | --- |
| `docs/adr/0002-simulation-model.md` | the decision, with the spike's measurements |
| `src/sim/random.ts` | seeded xoshiro128** streams; uniform, exponential and lognormal samplers |
| `src/sim/event_queue.ts` | a binary min-heap over parallel typed arrays, growable |
| `src/sim/fleet.ts` | fleet state as a struct of arrays, the capacity spread, the churn loop |
| `src/sim/types/*.ts` | the types those modules declare |
| `src/tasks/measure_churn.ts` | `deno task measure:churn`: 100,000 nodes for 30 virtual days, both distributions |
| `test/sim/*_test.ts` | determinism, heap order and ties, sampler means, offline share, capacity total |
| `docs/design.md` | the two decided rows and the Simulation section |
| `docs/plans/2026-11-30-project-plan.md` | `offlineDistribution` and `returnEmptyShare` in the run variables, defaults naming ADR-0002 |
| `docs/notes/2026-11-30-simulation-model.md` | the delivery note, with the measured numbers |
| `docs/README.md`, `docs/architecture.md`, `CLAUDE.md`, `TODO.md` | Terms, `src/sim/`, the task, ticked items |

## The decision

ADR-0002 decides:

- **Discrete-event, virtual time.** One single-threaded loop takes the earliest event; idle periods
  cost nothing. Time is a float64 count of microseconds, exact to 2^53 µs (about 285 years).
- **Determinism.** A seeded 32-bit generator (xoshiro128**), with one independent stream per
  purpose (churn, network, corruption) derived from the run seed; an insertion counter breaks ties
  in the event queue.
- **Per-node state as a struct of arrays:** `online`, `capacity`, `used`, `nextTransition` and
  `generation`, which a node's return with no data increments, so a holder list can tell a wiped
  node from the one it recorded. No object per node.
- **Churn as an alternating renewal process per node:** online periods exponential, offline periods
  lognormal by default (`offlineDistribution`: `lognormal` or `exponential`), with means that set the
  long-run offline share to `offlineFraction`; a returning node comes back empty with probability
  `returnEmptyShare`.
- **Storage spread:** lognormal capacities, scaled so the fleet total equals `fleetStorage`, with
  enough spread that some nodes cannot hold a 100 MB file.
- **Network and messages:** a message arrives after a lognormal delay, and only if the receiver is
  online when it arrives; an offline node cannot send. No bandwidth limit.
- **Corruption:** each read returns damaged bytes with probability `corruptionRate`.
- **Defaults** for `offlineDuration`, `offlineDistribution`, `returnEmptyShare`,
  `nodeStorageSpread`, `corruptionRate` and the message delay, each labeled unvalidated, with its
  reasoning.

## The spike

The spike builds the parts the ADR decides and measures them; they stay as the simulation's first
code. No new dependency: the generator and samplers take a few lines each, and the run
configuration's Zod schema waits for its own deliverable, so the spike takes a typed `FleetConfig`.

## Verification

- `deno task lint` passes with the new tests; each sampler and the heap have a test that fails on a
  wrong value.
- `deno task measure:churn` runs both distributions; the observed offline share matches
  `offlineFraction` within a stated tolerance, which validates the churn model against the
  closed-form figure. The ADR and the note quote the measured throughput and memory, with the date
  and machine.
- To check by hand: the ADR's defaults read as reasonable, and the design doc's changed rows and
  section read clearly.

## Order of work

0. Create `003-simulation-model` from `main`.
1. Save this plan; link it; update `TODO.md`.
2. Build the spike (generator, event queue, fleet, task, tests) until `deno task lint` passes.
3. Run `deno task measure:churn` and record the numbers.
4. Write ADR-0002 from the results; update the design doc, the project plan's run variables, the
   docs index, architecture and `CLAUDE.md`.
5. Run `deno task lint`, then the `docs-review` and `security-audit` skills; fix what they find.
6. Write the delivery note.
7. Stop and report what to check by hand.
8. On request: show the message and commit on `003-simulation-model`; fast-forward `main` and push
   both on a further request.
