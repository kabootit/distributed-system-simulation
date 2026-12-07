# Plan: Deliverable 6, the crawl decisions

> **Status:** approved 2026-12-07; in progress on the branch `006-crawl-decisions`
> ([delivery note](../notes/2026-12-07-crawl-decisions.md)). Edited in place until pushed, per
> [working-together.md](../rules/working-together.md).

## Context

The [project plan](2026-11-30-project-plan.md#order-of-work) builds the crawl first (step 4), and
its top design goal is consistency: crawl every reachable in-domain asset once, dedup correctly,
and know when the crawl has ended. Five rows of the [design doc](../design.md#decisions-at-a-glance)
wait on crawl ADRs: "Frontier and seen-set", "Coordination", "Crawl order", and the hard problems
"Crawl edge cases" and "Knowing when the crawl ends". The plan asks for an explicit justification
of the frontier's consistency. [ADR-0004](../adr/0004-full-scale-by-proxy.md) also left two debts
with the crawler: the validation of batched link messages, and measured values for the cost
model's crawl assumptions.

### Decisions made (2026-12-07)

- **Crawl decisions, as ADRs plus a measured spike.** The full working crawl (a `deno task` at
  10^9 assets with run configuration and report) is the next deliverable.
- **The coordination group is a model:** a register that answers only while a majority of its
  members is online, after message delays, with tokens that only increase. No library, and no
  hand-written consensus protocol. Whether the full build needs a real library stays a later
  decision.
- **Measure the baseline, cost the alternative.** The spike builds and measures at-least-once
  crawling (one owner per shard under a fenced lease) under churn. Exactly-once (a consensus round
  per batch per shard) gets a closed-form cost from the measured message counts.
- **Changed by the spike:**
  - redirects go back through the frontier one level deeper, so the seen-set and the depth limit
    end loops and endless chains, and the crawl needs no hop limit;
  - a depth limit, not a budget per URL pattern, bounds pages that never end;
  - completion uses each shard's quiet interval, because two idle snapshots of every shard never
    came under harsh churn.
- **Added in review (2026-12-07):** the spike measured the crawl at about 6 hours at full scale on
  one core, and the user asked why one core. `measure:crawl` now also times the crawl's link work
  across the machine's cores, so the crawl build starts from a measured speedup. The task gains
  `--allow-read=src`, which worker threads need to load their modules.
- Branch `006-crawl-decisions`, from `main` at `c491910`.

## The decisions

Three ADRs, each `active` once the spike's numbers are in:

- **ADR-0005, frontier and seen-set:** sharded by hash of the canonical URL; one owner per shard
  under a fenced lease; batches leased to workers and issued again on expiry; at-least-once, with
  duplicates tolerated because writes are idempotent. It sets the shard count, batch size and lease
  lengths. Its justification: the measured duplicate-fetch share and stall time under churn, against
  the closed-form message cost of exactly-once.
- **ADR-0006, coordination and the completion signal:** the group's duties (shard leases, fencing
  tokens, the completion watermark, the root hash), its size (from the measured no-majority share
  against the design doc's estimate), and termination detection: shards report counters of links
  sent and received, pending and leased, and the group declares completion on two equal idle
  snapshots. It states what the simulation models and what a deployment would need.
- **ADR-0007, the crawler's rules:** breadth-first order by link depth; canonicalization (resolve
  relative and protocol-relative forms, fold case and trailing slashes, drop fragments and tracking
  and session parameters); scope (host, scheme, dynamic endpoints, off-domain redirects); a
  redirect hop limit; a bound on pages that never end. Each rule judges from the URL and the
  response only, never from the corpus's ground-truth label; the label scores the rules.

## The spike

The code in `src/crawl/`, which `deno task measure:crawl` runs:

| Path | What |
| --- | --- |
| `src/crawl/canonical.ts` | canonicalization and scope rules: a verdict (follow, or skip with a reason) from an href, its base, and later the response |
| `src/crawl/score.ts` | the rules against ground truth over sampled pages: kept, skipped, missed and wrongly kept, per URL class |
| `src/crawl/frontier.ts` | a shard: seen-set, pending URLs by depth, leased batches, termination counters; canonical asset URLs held compactly by id, other URLs in a hash set, checked against plain string sets at small scale |
| `src/crawl/coordination.ts` | the modeled group: leases with fencing tokens, granted only with a majority online; the completion watermark |
| `src/crawl/crawl.ts` | the crawl on the event queue: batches out, fetches through `respond`, links back to their shards (one event per link, or one per batch), lease expiry and reissue, owner change, termination |
| `src/sim/fleet.ts`, `src/sim/event_queue.ts` | churn split into start and per-event steps so crawl and churn share one queue; the queue gains a payload field |
| `src/tasks/measure_crawl.ts` | prints the tables below, with the expected time first |
| `test/crawl/`, `test/sim/` | each rule on probe URLs; rules against ground truth; compact against plain seen-sets; a crawl with no churn reaching exactly the reachable ids; the same under churn; no early completion with a link in flight; a stale fencing token rejected; same seed, same run |

What it measures:

1. **Rules against ground truth** over a sample of pages at the target scale: every class kept or
   skipped as it should be, with counts of anything missed or wrongly kept.
2. **Batching validation,** ADR-0004's debt: a full crawl with one event per link against one per
   batch, no churn, with identical completeness and dedup counts. At 10^6 assets by default
   (seconds); at 10^7 on request, with its expected minutes printed first.
3. **The baseline under churn,** with nodes scaled to keep the target's 10^4 assets a node:
   completeness (every reachable asset), duplicate-fetch share, stalls while a shard waits for a new
   owner or the group for a majority, virtual crawl time, and no early completion.
4. **Rates for the cost model:** events per fetch, link handling per second, bytes per asset.
   Measured values replace the assumptions in `src/analysis/cost.ts`, and ADR-0004's tables update
   with `deno task cost`.

Out of scope, for the crawl build: storing content (the spike counts writes), replicated shard
logs (an owner change costs a modeled replay delay), rendering and parsing page bytes (links come
as hrefs from `linksOf`), run configuration and reports, the 10^9 run.

No new dependency.

## Docs

- ADR-0005, ADR-0006, ADR-0007 and their rows in `docs/adr/README.md`; ADR-0004's cost tables and
  the batching row's status.
- `docs/design.md`: the three decision rows and two hard-problem rows decided; the crawl components,
  consistency model and failure handling brought in line.
- `docs/plans/2026-11-30-project-plan.md`: new run variables (shard count, batch size, lease
  lengths, group size, depth and redirect limits), each naming its ADR.
- This plan, and the delivery note `docs/notes/2026-12-07-crawl-decisions.md`; Terms, architecture,
  `CLAUDE.md`, README, TODO.

## Verification

- `deno task lint` passes. Deliberate faults turn tests red: a canonicalization rule dropped, a
  seen-set that forgets, a lease that never expires, a termination check that ignores links in
  flight, a stale fencing token accepted.
- `deno task measure:crawl`, three runs: identical counts; rules, batching and churn rows all pass;
  the ADRs quote the tables, rates, wall time and memory.
- `deno task measure:churn`: throughput within run-to-run noise of ADR-0004's figures.
- To check by hand: each ADR's justification reads as defensible, and the design doc's changes
  read clearly.

## Order of work

0. Create `006-crawl-decisions` from `main`.
1. Save this plan; link it; update `TODO.md`.
2. Build the rules and their scoring; then the frontier, the coordination model and the crawl loop,
   with tests, until `deno task lint` passes.
3. Run `deno task measure:crawl` and `measure:churn`; update the cost model; record the results.
4. Write the three ADRs; update the design doc, ADR-0004, the project plan's run variables, the
   docs index, architecture, `CLAUDE.md` and README.
5. `deno task lint`; run the `docs-review` and `security-audit` skills; fix findings.
6. Write the delivery note.
7. Stop and report what to check by hand.
8. On request: commit on `006-crawl-decisions`, fast-forward `main`, push both; then a closing
   commit after the GitHub check.
