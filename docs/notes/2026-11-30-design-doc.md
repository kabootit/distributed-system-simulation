---
title: "Deliverable 2, the system design doc: Delivery Notes"
description: "docs/design.md: the system, its components, five flows as diagrams, the consistency model, failure handling, the hard problems and the simulation, with every decision open; plus deno task estimates, the tested closed-form numbers the doc cites."
---

# Deliverable 2, the system design doc: Delivery Notes

> Delivery record for Deliverable 2 of the [project plan](../plans/2026-11-30-project-plan.md#order-of-work),
> built to the [design doc plan](../plans/2026-11-30-design-doc.md). No ADR yet: the doc presents
> every decision as open, and the ADRs follow as later deliverables.

## Status

**Built, lint passing, checked by hand, committed and pushed** to the public GitHub repo, on the
branch `002-design-doc` (from `main` at `3d2bcae`) and on `main`, which fast-forwards to it.

| Piece | State |
| --- | --- |
| `docs/design.md`: overview, decisions, components, flows, consistency, failures, hard problems, estimates, simulation | Done; diagrams checked by hand in VS Code's preview |
| `deno task estimates` and its module and tests | Done; 12 tests, including the check that the doc carries the task's table |
| Docs index (Overview, 14 new Terms, plan and note links), architecture, `CLAUDE.md`, README, TODO | Done |
| `docs-review` and `security-audit` skills | Run; four docs findings fixed, no security findings |
| Types rule (`docs/rules/types.md`), added during review | Done; code brought into line, enforced by four structure tests and a `lint:security` check |
| Design decisions | All open, by design |

## Plan summary

The design doc comes before any simulation code. It describes the project plan's candidate design as
a baseline, with the main alternative at each point and the ADR that will decide it, so the next
deliverables (the simulation model, the corpus generator) start from a written design rather than
the plan's bullet list. The numbers the doc cites come from a tested task, not hand arithmetic.

## What shipped

### Docs

The documentation this deliverable adds or changes:

| Path | Content |
| --- | --- |
| `docs/design.md` | The system design: 10 sections, 5 Mermaid diagrams (4 sequence, 1 flowchart), a decisions table of 13 rows (crawl order among them), 8 components, the consistency model, failure handling, the 8 hard problems, the estimates table and what it argues, and the simulation |
| `docs/plans/2026-11-30-design-doc.md` | This deliverable's approved plan |
| `docs/README.md` | The design doc in the Overview; 14 new Terms (completion watermark, coordination group, fencing token, frontier, grace period, holder, manifest, Merkle root, pack block, repair loop, replication factor, ring, seen-set, virtual time); plan and note links |
| `docs/architecture.md` | `src/analysis/` and the `estimates` task |
| `CLAUDE.md`, `README.md`, `TODO.md` | The design doc and the task; the status line; Deliverable 2's items ticked |

### Code and tests

The Deno sources and their tests:

| Path | Content |
| --- | --- |
| `src/analysis/estimates.ts` | Replica and erasure-code unavailability, quorum loss, the smallest sufficient replication factor, collision odds, storage headroom; `ESTIMATES` (19 rows) and `estimatesTable()` |
| `src/tasks/estimates.ts` | `deno task estimates`, with no permissions |
| `test/analysis/estimates_test.ts` | 12 tests: exact and boundary values for each function, number formatting, table shape, and the doc-sync check |
| `src/*/types/*.ts` | Six types files, one per module that declares a shape; `DocsRule` and `SecurityCheck` make every lint rule and check name a literal type |
| `test/structure_test.ts` | Four new tests: declarations only in `types/` files, no runtime code in a types file, each types file beside its module, and a stated type on every top-level object constant |
| `src/analysis/types/estimates.ts` | `EstimateInputs`, the named shape of `INPUTS`, with fields named after the run variables (`offlineFraction`, `nodeCount`, `fleetStorage`, `corpusSizeMax`) |
| `src/lint/security.ts` | `checkAnyExceptions`: a `deno-lint-ignore` comment for `no-explicit-any` is a finding |

### The types rule

Review of `src/analysis/estimates.ts` asked why its types sat inline with the code. The answer
became [docs/rules/types.md](../rules/types.md), adapted from the Tranquil projects' types rule: no
`any` and no exceptions, types in their own files, named shapes, literal types for closed sets, one
typed boundary for outside data. All existing code moved to it in the same change.

## Gotchas worth remembering

- **Multiplying rounded ratios is not exact.** The first `binomial` multiplied `(n - j) / (j + 1)`
  ratios and returned 184756.00000000003 for C(20, 10) (rechecked with `deno eval` on the old
formula); its test caught it. Building each coefficient
  from the previous one keeps every step an integer.
- **The quorum is an erasure code.** A consensus group of n members is down when more than
  n - majority are offline, the same binomial tail as an erasure code that needs a majority of its
  shards, so `quorumUnavailable` reuses `erasureUnavailable`.
- **The design numbers argue against the plan's baseline in places.** At 10% offline, 3 replicas
  leave about a million chunks per billion unreadable at any instant, and a 10+10 erasure code at 2x
  storage leaves about 700; storage headroom, at 100x, does not constrain the choice. The redundancy
  ADR starts from these (unvalidated) numbers.
- **A delivery note's dead link fails the whole lint** until the note exists; write the note before
  expecting `deno task lint` to pass.

## Verification

Commands run on 2026-11-30, Deno 2.9.8 on an M1 Max:

- `deno task lint`: fmt check (25 files), `deno lint`, type-check, 62 tests (62 passed),
  `lint:docs` with no findings, `lint:security` with no findings.
- **The types rule's checks shown failing:** the four new structure tests went red against
  temporary files (an interface, then an untyped exported object, in `src/analysis/probe.ts`;
  runtime code in `src/analysis/types/orphan.ts` with no module beside it) and passed after their
  removal; the
  no-`any` exception check has probes for a line and a file exception; a misspelled rule name
  (`"em-dahs"`) fails `deno check` with TS2820.
- **Literal types found three places that built rule names as plain strings** (`checkDated`,
  `checkPlans`, and the manual-test helper); each now passes through a typed helper.
- `deno task estimates` prints the 19-row table; the doc-sync test failed before the table reached
  `docs/design.md` and passes now.
- **Each new test failed on a wrong value at least once or checks a hand-computed value:** the
  binomial test failed on the first implementation; the quorum test checks 3 × 0.01 × 0.9 + 0.001;
  `minReplicas` checks both sides of its boundary.
- **docs-review:** four findings, all fixed: "ring" undefined (now a Term), the decisions table
  using component words before Components (now a pointer), the coordination group's 0.9% lacking
  "unvalidated", and an outside technique named without a source (sentence reworded).
- **security-audit:** no findings. The new task holds no permissions, nothing in `src/` or `test/`
  touches the network, writes files or runs a process, and history holds no home paths, private
  emails, AI attribution, `runs/` or `build/`.

Checked by hand (2026-11-30), all three passed:

1. The five diagrams in `docs/design.md` render and read top to bottom in VS Code's preview, after
   two rounds of changes: the flowchart lost its crossing edges, and the sequence diagrams took
   their detail into loops, branches and notes. A local stylesheet tried for contrast blanked the
   diagrams and came out again; contrast in a dark VS Code theme stays a local setting, outside the
   repo.
2. The design doc reads clearly for a newcomer and for a blog reader.

3. After the push, the diagrams on GitHub read well, in light and dark mode.

Still to check by hand: nothing for this deliverable.

## Follow-ups

- The next deliverables: the simulation model (task A) and the corpus generator (task B) as ADRs,
  each with its own plan, then the redundancy ADR, which starts from this doc's estimates.
- The estimates assume independent failures; task A decides whether correlated churn (for example,
  devices that sleep at night) belongs in the fleet model, and the estimates gain a row if it does.
