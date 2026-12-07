# Plan: Deliverable 5, full scale by proxy (task D)

> **Status:** approved 2026-12-07; in progress on the branch `005-full-scale-by-proxy`
> ([delivery note](../notes/2026-12-07-full-scale-by-proxy.md)). Edited in place until pushed, per
> [working-together.md](../rules/working-together.md).

## Context

The [project plan](2026-11-30-project-plan.md#simulation-mandate)'s task D decides which technique
produces each task C measurement at full scale, and the validation that shows it matches full
fidelity. Task C measures crawl completeness, dedup correctness, durability under churn, recovery
time, read availability and read tail latency. The [design doc](../design.md#decisions-at-a-glance)'s
"Full scale by proxy" row and its "Simulation limits" hard problem wait on the task D ADR.
[ADR-0002](../adr/0002-simulation-model.md) (about 5 million events a second, 50 bytes a node) and
[ADR-0003](../adr/0003-corpus-generator.md) (about 5.2 million assets a second, nothing stored) give
the measured rates the decision rests on.

### Decisions made (2026-12-07)

- **ADR, cost model and one spike.** ADR-0004 decides. A tested cost model gives each measurement's
  full-fidelity cost at full scale, and a spike validates the design-independent techniques on
  availability under churn.
- **Full fidelity when it fits.** A measurement runs at full fidelity when the cost model says it
  fits the default budget. A proxy applies only where it does not, so fewer numbers depend on a
  proxy. `fidelity` becomes `auto`, `slice` or `full`, default `auto`.
- **Tail latency in an own log-bucket histogram:** fixed size, exact counts, 1% relative error per
  bucket, mergeable, no library. ADR-0004 decides it; the serve path builds it
  ([minimal-surface.md](../rules/minimal-surface.md)).
- **Importance sampling targets permanent loss,** an adjustment found in planning. Importance
  sampling on "all k holders offline at one instant" gives every hit the same weight, so it adds
  nothing over the exact formula. That event gets exact analysis, checked against a full scan of all
  10^9 chunks. Importance sampling goes to permanent loss (all k copies lost before repair), the
  path-dependent rare event the plan names, under a placeholder repair delay.
- **Found by the spike: the churn start.** The snapshots showed too few nodes offline; churn started
  each offline node on a fresh period and took days to settle. `runChurn` now starts nodes in their
  long-run state, and ADR-0002 notes the change.
- Branch `005-full-scale-by-proxy`, from `main` at `35b0d98`.

## The decision

ADR-0004, "Full scale by proxy", decides:

- **The rule:** full fidelity when the cost model's predicted time and memory fit the default budget
  (16 GB and 10 minutes, unvalidated until measured); otherwise the cheapest technique whose
  validation has passed; otherwise the number carries the label "unvalidated at full scale".
- **A table with one row per task C measurement:** its full-fidelity cost, its technique, its
  validation (what runs side by side, at what scale), and its tolerance. The planned rows:
  - read availability: a full scan over all chunks at each snapshot, with implicit placement (no
    stored holder lists) and exact analysis beside it, validated by the spike;
  - durability: replica counts by full scan plus sparse deviations; permanent loss by exact
    analysis plus importance sampling, validated by the spike against direct simulation at raised
    rates;
  - recovery time: full fidelity (repair work per empty return is tens of thousands of copies, at
    about 60 empty returns a day), with the histogram;
  - crawl completeness and dedup correctness: ground truth from ADR-0003 makes both exact counts.
    The cost model decides between full fidelity and batched events. Its event counts per page are
    assumptions, labeled unvalidated until the crawl measures them;
  - read tail latency: sampled reads run message by message, with quantiles from the histogram and
    the read count that bounds each quantile.
- **Tolerances:** 5 standard errors for counts and shares, as in ADR-0003; 5 combined standard errors
  between importance sampling and direct simulation.
- **Defaults** for the run variables the plan leaves to this ADR: `fidelity` `auto`, and `sliceShare`
  0.01 (1,000 nodes, always including the busiest), unvalidated until a slice runs.

## Code

The files this deliverable adds or changes:

| Path | What |
| --- | --- |
| `src/analysis/cost.ts` | the cost model: per measurement, full-fidelity events, memory and time at the measured rates, and whether it fits the budget |
| `src/tasks/cost.ts` | `deno task cost`: prints the table ADR-0004 carries verbatim, with a test that the two match |
| `src/proxy/availability.ts` | placeholder uniform placement (k distinct holders by hash), the exact all-offline probability, a full scan for every k up to 10 in one pass, and a sampled estimate |
| `src/proxy/loss.ts` | permanent loss under churn with a placeholder repair delay: direct simulation, importance sampling on the empty-return share, and an approximate closed form |
| `src/sim/fleet.ts` | an optional snapshot hook in `runChurn` |
| `src/tasks/measure_proxy.ts` | `deno task measure:proxy`: churn at 100,000 nodes, daily snapshots, each k from 1 to 10 by full scan of 10^9 chunks, by sample and by exact analysis; then permanent loss three ways |
| `src/proxy/types/`, `src/analysis/types/cost.ts` | the types |
| `test/proxy/`, `test/analysis/cost_test.ts`, `test/sim/fleet_test.ts` | the exact formula against brute force; scan, sample and exact agreeing at small scale; distinct holders; importance sampling agreeing with direct simulation; the snapshot hook; the cost model's arithmetic and doc sync |

No new dependency. The placement and repair models in `src/proxy/` are placeholders for validating
techniques, not design decisions; the placement and redundancy ADRs replace them.

## Docs

- `docs/adr/0004-full-scale-by-proxy.md` and its row in `docs/adr/README.md`.
- `docs/design.md`: "Full scale by proxy" and "Simulation limits" decided; the Simulation section's
  proxy bullet.
- `docs/plans/2026-11-30-project-plan.md`: `fidelity` and `sliceShare` defaults naming ADR-0004.
- This plan, and the delivery note `docs/notes/2026-12-07-full-scale-by-proxy.md`.
- `docs/architecture.md`, `CLAUDE.md`, `README.md`, `TODO.md`, and Terms in `docs/README.md`.

## Verification

- `deno task lint` passes with the new tests. Deliberate faults turn tests red: an off-by-one in the
  exact formula, a holder draw that allows repeats, an unweighted importance sample, a unit slip in
  the cost model.
- `deno task measure:proxy`, three runs: scan and exact agree within 5 standard errors at every
  snapshot and every k; the sample agrees with both; importance sampling agrees with direct
  simulation at raised rates. The ADR quotes the table, the scan rate, the wall time and the memory.
- `deno task measure:churn`: throughput within run-to-run noise of ADR-0002's figures.
- To check by hand: the ADR's table reads as a defensible answer for each measurement, and the
  design doc's changes read clearly.

## Order of work

0. Create `005-full-scale-by-proxy` from `main`.
1. Save this plan; link it; update `TODO.md`.
2. Build the snapshot hook, `src/proxy/`, the cost model and their tests until `deno task lint`
   passes.
3. Run `deno task measure:proxy` and `deno task measure:churn`; record the results.
4. Write ADR-0004; update the design doc, the project plan's run variables, the docs index,
   architecture, `CLAUDE.md` and README.
5. `deno task lint`; run the `docs-review` and `security-audit` skills; fix findings.
6. Write the delivery note.
7. Stop and report what to check by hand.
8. On request: commit on `005-full-scale-by-proxy`, fast-forward `main`, push both; then a closing
   commit after the GitHub check.
