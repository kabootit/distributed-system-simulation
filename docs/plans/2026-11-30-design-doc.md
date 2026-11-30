# Plan: Deliverable 2, the system design doc

> **Status:** approved 2026-11-30; in progress on the branch `002-design-doc`
> ([delivery note](../notes/2026-11-30-design-doc.md)). Edited in place until pushed, per
> [working-together.md](../rules/working-together.md).

## Context

The [project plan](2026-11-30-project-plan.md#order-of-work) calls for `docs/design.md` before any
simulation code: what the system does, its components, how it works end to end, its consistency
model, failure handling, the answer to each hard problem, and how the simulation reaches full scale
by proxy. The doc explains; the ADRs decide. A decision still open shows in the doc as open, with its
options and the ADR that will decide it. The next deliverables (tasks A and B, as ADRs) build on this
doc.

### Decisions made (2026-11-30)

- The closed-form estimates the doc cites come from tested tooling, `deno task estimates`, not hand
  arithmetic ([working-together.md](../rules/working-together.md)); each one carries "unvalidated"
  until the simulation checks it ([verify-derived-values.md](../rules/verify-derived-values.md)).
- No ADRs in this deliverable: the doc presents the project plan's candidate design as the baseline,
  with every decision open. Tasks A and B follow as deliverables of their own, each with its own plan.
- Branch `002-design-doc`, from `main` at `3d2bcae`.
- Added during review: the [types rule](../rules/types.md), adapted from the Tranquil projects'
  rule, and the code brought into line with it (types in `types/` files, literal types for rule and
  check names), since the deliverable's own code prompted it.

## Deliverables

The files this deliverable adds or changes:

| Path | What |
| --- | --- |
| `docs/design.md` | the design doc (outline below) |
| `src/analysis/estimates.ts` | pure closed-form functions, the rows of cited estimates, a markdown renderer |
| `src/tasks/estimates.ts` | `deno task estimates`: prints the table, through `runTask()` |
| `test/analysis/estimates_test.ts` | known values, edge cases, and a check that `docs/design.md` embeds exactly the table the task prints |
| `deno.json` | the `estimates` task, with no permissions |
| `docs/notes/2026-11-30-design-doc.md` | the delivery note |
| `docs/README.md` | the design doc in the Overview, new Terms, this plan and the note |
| `docs/architecture.md`, `CLAUDE.md`, `README.md` | `src/analysis/`, the `estimates` task, the status line |
| `TODO.md` | each Deliverable 2 item ticked as it lands |
| `docs/rules/types.md` | the types rule, linked from `docs/README.md` and `CLAUDE.md` |
| `src/*/types/*.ts` | every module's types and interfaces, moved out of the code |
| `test/structure_test.ts`, `src/lint/security.ts` | the checks that enforce the types rule |

## The estimates module

`src/analysis/estimates.ts` holds pure functions with stated return types:

- `replicaUnavailable(f, k)`: `f^k`, the chance that all k holders of a chunk are offline at one
  instant, with independent failures (the plan's fleet model).
- `erasureUnavailable(f, data, parity)`: the binomial tail, the chance that more than `parity` of
  `data + parity` shards are offline, summed term by term.
- `expectedCount(items, p)`: items times a probability.
- `minReplicas(f, items, target)`: the smallest k with expected unreadable items below the target.
- `collisionProbability(keys, bits)`: the birthday bound `-expm1(-n(n-1)/2^(bits+1))`, accurate for
  tiny values.
- Storage overhead for replication and erasure coding, the replication factor that storage headroom
  allows, and per-node averages.
- `ESTIMATES`, one row per number the doc cites, and `estimatesTable()`, the markdown the task prints
  and the doc embeds.

Each number's caveat goes in the doc: these figures describe availability at one instant under
independent failures. If every offline node returns with its data intact (a task A decision), offline
means unavailable, not lost; permanent loss then comes only from corruption or a node that returns
empty, which the simulation models.

Tests cover exact cases of `f^k`, binomial terms over all outcomes summing to 1, `erasureUnavailable`
with no parity, the collision odds for a billion keys at 64 and 256 bits, the boundaries of
`minReplicas`, and the doc-sync check, so a changed formula fails until the doc follows.

## The design doc

`docs/design.md`, with H2 and H3 headings only, a lead-in for every table, and vertical Mermaid
diagrams with quoted labels:

1. **Opening:** what a reader gets, "the doc explains, the ADRs decide", and the design's status.
2. **Overview:** the system in a paragraph, the target scale, the goals in priority order.
3. **Decisions at a glance:** every decision point with its baseline, main alternative, trade-off,
   status and deciding ADR.
4. **Components:** crawler workers, frontier and seen-set shards, coordination group, chunk store,
   manifest, repair loop, serve path, redeploy; each with its job, the state it owns, where that state
   lives, and how it fails and recovers.
5. **How it works:** five diagrams with prose: the crawl to its completion signal, a file becoming
   chunks on nodes, a verified client read, repair after a node leaves and returns, and redeploying
   the site.
6. **Consistency model:** each piece of shared state, its guarantee, and why that suffices.
7. **Failure handling:** churn, corrupt bytes, duplicate crawls, crawler traps.
8. **Hard problems:** the project plan's eight, each with its baseline answer and deciding ADR.
9. **Estimates:** the table from `deno task estimates`, its assumptions, and what each number argues.
10. **The simulation:** how the fleet, corpus and network run in one process, and the proxy
    techniques with their validation.

## Verification

- `deno task lint` passes, with the new tests; each new function has a test that fails on a wrong
  value.
- `deno task estimates` prints the table, and the doc-sync test confirms the doc carries it verbatim.
- `lint:docs` passes, and `docs/design.md` is reachable from `docs/README.md`.
- To check by hand: the five diagrams render and read top to bottom (VS Code needs a Mermaid preview
  extension; GitHub renders them once the branch reaches it), and the doc reads clearly for a newcomer
  and for a blog reader.

## Order of work

0. Create `002-design-doc` from `main`.
1. Save this plan; link it from `docs/README.md`; update `TODO.md`.
2. Write the estimates module, its tests and the task.
3. Write `docs/design.md`, pasting the task's output into the Estimates section through the Edit tool.
4. Update `docs/README.md`, `docs/architecture.md`, `CLAUDE.md`, `README.md` and `TODO.md`.
5. Run `deno task lint` until it passes; run the `docs-review` and `security-audit` skills and fix
   what they find.
6. Write the delivery note.
7. Stop and report what to check by hand.
8. On request: show the message and commit on `002-design-doc`; after review, fast-forward `main`;
   push both on a further request.
