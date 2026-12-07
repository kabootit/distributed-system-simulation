---
title: "Deliverable 6, the crawl decisions: Delivery Notes"
description: "ADR-0005, ADR-0006 and ADR-0007 decide the crawl: a sharded frontier under fenced leases that crawls at least once, one small group for leases and the completion signal, and the crawler's rules. A spike crawls 10^6 assets to its completion signal in six scenarios and reaches every asset, harsh churn included. It replaced the design doc's termination rule, raised the depth limit, and measured the crawl at about 6 hours at full scale, far over the run budget."
---

# Deliverable 6, the crawl decisions: Delivery Notes

> Delivery record for Deliverable 6 of the [project plan](../plans/2026-11-30-project-plan.md#order-of-work),
> built to the [crawl decisions plan](../plans/2026-12-07-crawl-decisions.md).
> [ADR-0005](../adr/0005-frontier-and-seen-set.md), [ADR-0006](../adr/0006-coordination-and-completion.md)
> and [ADR-0007](../adr/0007-crawler-rules.md) record the decisions and the measurements behind
> them.

## Status

**Built, lint passing, checked by hand, committed and pushed** to the public GitHub repo, on the
branch `006-crawl-decisions` (from `main` at `c491910`) and on `main`, which fast-forwards to it.

| Piece | State |
| --- | --- |
| ADR-0005, frontier and seen-set | Written, `active`; its defaults labeled unvalidated |
| ADR-0006, coordination and the completion signal | Written, `active`; the group is a model |
| ADR-0007, the crawler's rules | Written, `active`; every URL class scored against ground truth |
| `src/crawl/`: rules, score, frontier, coordination, crawl, scenarios | Done |
| `deno task measure:crawl` | Done; every run at 10^6 assets gave the same counts, every scenario and every class passing; the link work measured across cores |
| Churn as shareable steps, the network delay and the message pool in `src/sim/` | Done |
| Cost model and ADR-0004 | Updated with the measured crawl: over budget in time and memory |
| Design doc, project plan run variables, docs index, architecture, `CLAUDE.md`, README, TODO | Updated |
| `docs-review` and `security-audit` skills | Run; six docs findings and one security finding fixed; one permission added and reviewed |

## Plan summary

The crawl comes first in the plan's build order, and five rows of the design doc waited on its
decisions. Three choices came from the user in plan mode: ADRs on a measured spike, with the full
working crawl next; the coordination group as a model, with no consensus library; and the
at-least-once baseline built and measured, with exactly-once costed in closed form. The spike then
changed three things the plan and the design doc had assumed, listed under
[Gotchas](#gotchas-worth-remembering).

## What shipped

### Code and tests

The Deno sources and their tests:

| Path | Content |
| --- | --- |
| `src/crawl/canonical.ts` | `DEFAULT_RULES`, `judgeLink` (canonical URL or the reason to skip), `judgeResponse` (stored, redirect, missing, error, empty page) |
| `src/crawl/score.ts` | `followLink` (one link, as the crawl would follow it), `scoreRules` and `scoreTable` (the rules against ground truth, per URL class) |
| `src/crawl/frontier.ts` | `createFrontier`, `keyOf` and `urlOf` (a URL as a key), `offer`, `lease`, `finish`, `requeue`, `markFetched`, `shardOf`, `isIn` |
| `src/crawl/coordination.ts` | `createGroup`, `hasMajority`, `grant`, `accepts`, `complete` |
| `src/crawl/crawl.ts` | `DEFAULT_CRAWL` and `runCrawl`: the whole crawl on the event queue, shared with churn |
| `src/crawl/scenarios.ts` | the six scenarios, `runScenario`, `sameCounts`, `crawlTable`, `effortTable` |
| `src/crawl/link_work.ts` | `linkWork`: the part of a page fetch that depends only on the page (generate its links, judge each, find the asset each followed link names) |
| `src/crawl/link_worker.ts`, `src/crawl/cores.ts` | that work on worker threads: `measureCores`, `coreCounts`, `sameWork`, `coresTable` |
| `src/sim/fleet.ts` | `startChurn` (churn as a start and a per-event step on a shared queue), which `runChurn` now uses; `SECOND` |
| `src/sim/network.ts` | `networkDelay` (ADR-0002's lognormal delay) and `MessagePool` (payloads for messages in flight) |
| `src/analysis/cost.ts` | the crawl's cost from measured rates; a run that fits neither way reports itself over budget |
| `src/tasks/measure_crawl.ts` | `deno task measure:crawl`, with `--assets=`, `--pages=` and `--link-pages=`, holding `--allow-read=src` for its worker threads |
| `src/crawl/types/`, `src/sim/types/` | the types |
| `test/crawl/`, `test/sim/network_test.ts`, `test/analysis/cost_test.ts` | 57 new tests: 53 over the rules, their score, the frontier, the group and its quiet intervals, the crawl, the scenarios, the link work and its split across threads; 3 over the network delay and the pool; 1 more over the cost model |

### Docs

The documentation this deliverable adds or changes:

| Path | Content |
| --- | --- |
| `docs/adr/0005-frontier-and-seen-set.md` | Shards and owners, the seen-set, batches and leases, why not exactly-once, the runs |
| `docs/adr/0006-coordination-and-completion.md` | The group's duties and size, the completion signal by quiet intervals, what the simulation models |
| `docs/adr/0007-crawler-rules.md` | Canonical URLs, scope, responses, order, the depth limit, the rules' score |
| `docs/adr/0004-full-scale-by-proxy.md` | The cost tables and the rule's wording, with the measured crawl |
| `docs/design.md` | Three decision rows and two hard-problem rows decided; the crawl's components, diagram, consistency table and trap handling brought in line |
| `docs/plans/2026-11-30-project-plan.md` | Eight run variables from the three ADRs |
| `docs/README.md` | Six Terms (at-least-once, batch, canonical URL, depth, lease, quiet interval); the plan and the note |

## Gotchas worth remembering

- **The design doc's termination rule could not finish under harsh churn.** "Two snapshots in a row
  with every shard idle" needs every shard to have an owner at one moment. With 1,024 shards, each
  ownerless about 4% of the time, the moment never came: the first harsh run crawled everything and
  then ran to its one-day limit. Each shard now has its own quiet interval, and the crawl is
  complete when they share an instant.
- **Links sent and received do not balance under churn,** so the rule does not count them. A worker
  that leaves strands links, and its batch's second issue sends them again.
- **Too tight a depth limit loses assets silently.** Depth is the depth of first discovery, not the
  shortest path, and a page first reached through a redirect chain passes the extra depth on. The
  deepest asset reached 14 on a six-level corpus; the default went from 16 to 32.
- **Batching events undercounted duplicates under churn.** One event stood for a whole batch's
  fetches, so a worker that left mid-batch had fetched nothing. The batched mode now counts the
  fetches made by the time the worker left, and the two modes agree: 0.907% against 0.910%.
- **Events are not what the crawl costs.** Batching cut events 150-fold and wall time by a sixth.
  The time goes to links as text. ADR-0004's cost model had assumed events and was off by a factor
  of 40. The model priced the crawl at churn's event rate without ever timing one page fetch; a
  short profile before that table would have caught it.
- **The spike ran on one core without asking whether it had to.** ADR-0002's single loop is there
  for determinism, and the spike kept all the work in it. The user asked why, in review. The link
  work is pure, so it can leave the loop: measured on worker threads, 10 cores do it 5.9 to 6.1
  times faster than one, with identical counts.
- **The URLs that are not assets are half as many again as the assets,** and the spike holds them
  as strings. At full scale that alone exceeds the memory budget.

## Verification

Commands run on 2026-12-07, Deno 2.9.8 on an M1 Max:

- `deno task lint`: fmt check (98 files), `deno lint`, type-check, 197 tests (197 passed),
  `lint:docs` with no findings, `lint:security` with no findings.
- `deno task measure:crawl`, three final runs at 10^6 assets, 10,000 scored pages and 200,000
  link-work pages: identical counts (the tables in ADR-0005 and ADR-0007). Every URL class passes
  its score, with `trap` bounded; all six scenarios end on the completion signal with every one of
  990,000 reachable assets done, nothing pending or leased, and no done report ahead of its links;
  batched events and one event per link give identical counts without churn; the link work finds
  the same counts at 1, 2, 4, 8 and 10 cores, 5.9 to 6.1 times faster on 10 than on 1. A run took
  178 to 181 seconds and 810 to 826 MB. Seven earlier runs, before the task gained its memory,
  link-count and cores output, gave the same crawl counts.
- `deno task measure:churn`, three runs after churn became shareable steps: the same events and
  offline shares as before (0.1000 and 0.1001), at 4.54 to 4.87 million events a second for
  lognormal downtime and 5.51 to 5.63 for exponential, within the range of earlier runs.
- **Two one-off scripts, not kept,** ran from the session's scratch folder: a profile that split a
  page's time into generating, judging and keying its links, and a first timing of that work on
  worker threads. `measure:crawl`'s cores section replaced both as the source of every figure the
  docs cite.
- **Not validated here:** anything at 10^9 assets; a crawl that itself runs its link work on worker
  threads (the spike's crawl stays on one core; the task times only the link work across cores);
  default churn over a crawl long enough to lose owners (the full fleet finished this corpus in 90
  virtual seconds); the group's no-majority share, which stays the closed-form estimate; the
  fencing check, which no run exercises because the simulation's clocks are perfect.
- **Each kind of fault turned tests red:** nine deliberate faults, each made with `sed` on a backup
  copy and restored afterwards:
  1. paths not lowercased: 2 tests;
  2. a seen-set that forgets: 2 tests;
  3. a batch lease that never runs out: 1 test;
  4. a termination poll that ignores leased batches: 2 tests;
  5. a stale fencing token accepted: 1 test;
  6. one idle report counted as a quiet interval: 3 tests;
  7. a moved counter still counted as quiet: 3 tests;
  8. a done report sent ahead of its links' acknowledgments: 3 tests;
  9. batched fetches left uncounted when a worker leaves: 1 test.
- **The first fault pass found gaps, now closed.** Faults 3, 6, 8 and 9 passed every test at
  first: each guards against a race or a wait the seeds did not hit. The quiet-interval rule moved
  into `coordination.ts` with unit tests; the crawl now counts done reports that arrive ahead of
  their links, which must be zero; and the tests gained two scenarios (polling ten times a second, and
  workers that leave and stay away).
- **One fault still passes, by design:** removing the shortcut that puts a restarted worker's batch
  back at once changes no result, because the lease's timer does the same job later.
- **docs-review:** six findings, fixed: 25 passive constructions (the linter's); ADR-0005's cost
  table used "peak pending" without saying what it is (friction); ADR-0006 said the harsh run's
  work "ended earlier" than its signal, which nothing measured (broken); its completion delay said
  two rounds where three is the bound (broken); ADR-0007 said trap links lead to "a few hundred"
  pages where the generator's 360 is the checked figure (polish); ADR-0004's memory figure first
  came from the whole process and overstated a crawl's (broken, now measured per crawl).
- **security-audit:** one finding, fixed: `measure:crawl` accepted up to 10^8 assets, about 60 GB
  by its own estimate, on a 64 GB machine; the cap is now 2 × 10^7, about 12 GB.
- **One permission added:** `measure:crawl` holds `--allow-read=src`. Deno refuses to start a
  worker thread from a file, or to load that worker's imports, without read access; `src` is the
  narrowest grant that works (the worker file alone fails on its first import). It is read-only,
  inside the repo, and narrower than the `--allow-read=.` the lint tasks hold; `lint:security`
  accepts it. Nothing touches the network, writes files, runs a process, reads the environment or
  adds an import; the crawl parses only URLs the generator emits, on website.com and `.example`
  hosts, and fetches none.

Checked by hand (2026-12-07), all five passed:

1. Each ADR's justification reads as defensible: at-least-once over exactly-once (ADR-0005), the
   quiet-interval rule (ADR-0006), the depth limit over a pattern budget (ADR-0007).
2. The design doc's crawl diagram and its changed rows read clearly.
3. ADR-0004's changed cost table and its "over budget" result read clearly.
4. The `--allow-read=src` grant on `measure:crawl` in `deno.json` is acceptable.
5. After the push, the ADRs and the design doc read well on GitHub.

Still to check by hand: nothing for this deliverable.

## Follow-ups

- **The crawl build must fit a run's budget, or the budget must change, and this comes first.** The
  spike's crawl would take about 6 hours and far more than 16 GB at full scale. Measured: the link
  work on 10 cores, about 6 times faster, which brings it to about 53 minutes. Not yet measured:
  links as ids for most pages with the text path on a validated sample, and compact keys for
  non-asset URLs. Moving the link work to worker threads amends ADR-0002.
- The crawl build renders page bytes and parses links out of them, and moves the empty-page rule to
  a comparison of bytes.
- The group needs membership change once crawls last hours.
- The placement ADR replaces the shard owner candidates; the store ADRs make the shard log real.
- A full-scale run under default churn checks the closed forms for duplicates and ownerless time.
