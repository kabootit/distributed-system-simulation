# Plan: Deliverable 7, the crawl at full scale

> **Status:** approved 2026-12-07; in progress on the branch `007-crawl-at-full-scale`. Edited in
> place until pushed, per [working-together.md](../rules/working-together.md).

## Context

[Deliverable 6](2026-12-07-crawl-decisions.md) decided the crawl
([ADR-0005](../adr/0005-frontier-and-seen-set.md) to [ADR-0007](../adr/0007-crawler-rules.md)) and
measured it in a spike at 10^6 assets. The spike's crawl would take about 6 hours on one core and
far more than 16 GB at 10^9 assets, so the cost model of
[ADR-0004](../adr/0004-full-scale-by-proxy.md#the-cost-model) marks a default run over budget from
its first measurement. This deliverable builds the crawl that runs at full scale.

### Decisions made (2026-12-07)

- **The crawl of 10^9 assets finishes in 10 minutes of wall time on this machine. This limit is
  hard:** a crawl that passes it stops and fails, and the deliverable stays open until a
  full-scale run passes.
- **16 GB of memory, hard,** on the same terms.
- **Scope: the engine only.** Run configuration, presets and reports are Deliverable 8.
- **Page bytes later,** as their own deliverable. This one validates against the URL-text path
  the spike built (href strings through the crawler's rules).
- **Worker threads do the pure fetch work, and one loop decides.** Frontier shards split across
  threads, each with its own event queue, stays the fallback: it has a higher ceiling and rewrites
  the loop.
- Branch `007-crawl-at-full-scale`, from `main` at `e74e00d`.

### What the planning timed

One-off scripts fed to Deno on stdin, on one core, against the 10^9 corpus. Each figure is
unvalidated until step 5 of the [order of work](#order-of-work) times it as tooling:

| Unit of work | Measured | At 10^9 assets |
| --- | --- | --- |
| A page's links as ids, with no URL text | 1.15 million pages a second (18,500 with text, ADR-0005) | about 300 core-seconds |
| The loop's work per followed link: shard, counter, seen bit, queue | 6 to 11 ns | 60 to 110 s for 10.2 billion links |
| The loop's work per fetch: mark the URL fetched | 19 ns | about 30 s for 1.46 billion fetches |

The estimate for the whole crawl at 10^9 assets: 3 to 5 minutes and 9 to 12 GB, unvalidated.

## The decision

ADR-0008, the crawl at full scale, in four parts. The ADR goes `active` once the runs below
measure each part:

1. **Links as ids, URL text on a sample.** The generator already draws each link as a class and
   numbers, then renders an href. The id path skips the text: it maps each draw straight to what
   the crawler's rules do with that class (a key to follow, or a reason to skip). The text path
   (href, `judgeLink`, `respond`, `judgeResponse`) stays the reference, and runs for a share of
   the fetched URLs, chosen by hash of the key: `sliceShare`, 0.01 (ADR-0004). For every sampled
   URL the two paths must give the same outcome, the same followed keys in the same order, and
   the same skip counts. Agreement is exact, and any mismatch fails the run.
2. **Compact keys.** A URL is a number: an asset's id, or a pattern code and a number for each
   other URL shape website.com emits (`/missing/<n>`, `/r/<target>`, `/rc/<hops>/<target>`,
   `/calendar/<year>-<month>` and the rest). The mapping is exact and reversible, and a URL of no
   known shape falls back to a string table. A URL's shard is the hash of its key, which for a
   non-asset URL now depends on the URL itself and no longer on the order of first sight. State
   lives in bitsets (seen, fetched, done), an open-addressing set for the non-asset keys, and
   chunked typed-array queues per shard and depth.
3. **Pure fetch work on worker threads, one loop decides.** A fetch (answer the URL, judge the
   answer, produce its links) depends only on the key and its depth. When a batch reaches its
   worker node, the loop hands the batch to a thread. When the batch's `fetched` event comes up,
   the loop takes the result, and waits only when the result is not ready. The loop alone owns
   the frontier, the seen-set and the order of events, so the same seed gives the same run at any
   thread count and timing. This amends [ADR-0002](../adr/0002-simulation-model.md) with a note
   and keeps its model.
4. **The limits.** `deno task crawl` stops and exits 1 past 600 s of wall time or 16 GB of
   resident memory, and prints both against their limits when it passes.

## The code

The loop in `src/crawl/crawl.ts` stays the one crawl. The fetch work sits behind two providers
(text and ids) and runs in two places (inline and on worker threads), so every mode shares the
leases, the churn handling and the completion rule that Deliverable 6 tested.

| Path | Change |
| --- | --- |
| `src/corpus/links.ts` | `drawLinks`: each link's class, number, target and form into reused typed arrays; `linksOf` renders hrefs from the same draws, with unchanged output |
| `src/crawl/keys.ts` (new) | compact keys: a URL to its key and back, the pattern table, a key's shard |
| `src/crawl/frontier.ts` | bitsets, the set of non-asset keys, chunked queues; `offer`, `lease`, `finish`, `requeue` and `markFetched` keep their meaning |
| `src/crawl/fetch_work.ts` (new) | the pure fetch of a group of keys and depths into a typed-array result, by text and by ids, and their comparison for sampled URLs. A stored asset also yields its content id and size, summed as bytes fetched |
| `src/crawl/fetch_worker.ts`, `src/crawl/fetch_pool.ts` (new) | the worker entry; the pool, which sends groups of batches ahead and hands results back in event order |
| `src/crawl/crawl.ts` | batches in a typed pool in place of a map of objects; `runCrawl` returns a promise and awaits only a missing result; it checks the wall and memory limits between events |
| `src/crawl/scenarios.ts` | each batched scenario also runs with ids inline and with ids on worker threads, and every count must match |
| `src/analysis/cost.ts` | the crawl rows from the engine's measured rates; `deno task cost` and ADR-0004's tables follow |
| `src/tasks/crawl.ts` (new), `deno.json` | `deno task crawl`: `--assets=` (default 10^9) and `--threads=`; it prints its expected time and memory first, and holds `--allow-read=src` for its threads and nothing else |
| `test/crawl/`, `test/corpus/links_test.ts` | the tests below |

`link_work.ts`, `link_worker.ts` and `cores.ts` stay as they are: ADR-0005 cites their table, and
it measures what the sampled text path costs. No new dependency.

## The validation chain

Each step compares against the one before it, so the full-scale numbers rest on the spike's
full-fidelity crawl:

1. One event per link against batched events, on the text path at 10^6 assets: identical counts
   (Deliverable 6).
2. The text path against the id path in the same loop, at 10^6 assets, in all six scenarios,
   churn included: every count identical, since the keys, shards and random draws are the same.
3. Ids inline against ids on 1, 2 and all worker threads: every count identical.
4. Once, at 10^7 assets, the largest scale where the text reference fits a sitting:
   `deno task measure:crawl --assets=10000000`, with the same comparisons.
5. At 10^8 and 10^9 assets: the 1% text sample inside the run, with zero mismatches; every
   reachable asset done; bytes fetched beside the estimate from `deno task corpus:stats`.

The tests this adds:

- `linksOf` unchanged by the refactor, against a checksum taken before it;
- a key's round trip for every pattern, lookalike URLs, and the fallback;
- the id path against the text path for every URL of a 10^5-asset corpus and for probes of every
  class;
- the frontier's structures against plain sets and arrays;
- the pool against inline work;
- the same seed giving the same counts at 1, 2 and 4 threads under churn;
- each limit stopping a crawl and failing it.

## The runs

The runs this deliverable makes, with the time and memory to expect. Approval of this plan
approved them, and each prints its own estimate first:

| Run | Expected | Why |
| --- | --- | --- |
| `deno task measure:crawl`, three times | about 4 minutes each, under 1 GB | the comparisons at 10^6 assets, with stable counts |
| `deno task measure:crawl --assets=10000000`, once | about 25 minutes, about 6 GB | validation at 10^7 assets |
| `deno task crawl --assets=100000000`, three times | under 1 minute each, about 2 GB | rates and memory for the gate |
| `deno task crawl`, three times | 3 to 5 minutes each, 9 to 12 GB; it stops itself at 10 minutes or 16 GB | the limits, at full scale |

**The gate before the first run at 10^9 assets:** the runs at 10^8 must finish in 30 s or less and
predict 12 GB or less at 10^9. The gate sits at half the limit because the seen-set fits the
processor's cache at 10^8 assets and not at 10^9. If the gate or a full-scale run fails, the
levers come in this order, each measured:

1. worker threads merge the repeated link keys within a group, since the same popular targets
   recur;
2. the top entries of the loop's profile;
3. a stop and a report, with the cost of the fallback (shards split across threads) worked out.

The limits do not move.

### Where the gate stands (2026-12-07)

The gate is not met. `deno task crawl --assets=100000000` on 9 worker threads, seed 1, takes
64 s and 3.2 GB of resident memory, against the gate's 30 s. Every check of the run passes:
99,000,000 of 99,000,000 reachable assets done, 1,444,679 URLs also fetched by text with no
disagreement, and the bytes fetched 1.6 standard errors from the corpus sample's estimate. The
first build of the engine took 88.5 s for the same run.

What the levers gave, each measured at 10^8 assets on this machine:

- **Fetches read the seen-set.** In place of lever 1: a fetch looks at the frontier's seen bits
  and sends a link to a URL already seen as its shard alone. 80.0% of followed links take that
  path, and each costs the loop about 2 ns in place of a lookup.
- **Totals per batch from the fetch,** so the loop keeps no count per URL.
- **The profile's top entries:** one draw for a batch's fetch time, plain writes of seen bits,
  a staged and flat frontier, timers of fixed length in lanes beside the event heap, and no
  temporary views in the pool.

A sampling profile of the loop's thread (V8's, through `node:inspector`, in a one-off script) is
now flat: its largest entry is 10% and ten entries hold 3% to 10% each. An earlier build took the
same time, 74 s, on 5, 7 and 9 worker threads, so the fetch work is not the limit: the one loop
that decides is. Its work is about 0.45 µs a URL, and no single change left would halve it.

From 64 s at 10^8 assets, a run at 10^9 would take an estimated 450 to 640 s and 12 to 14 GB,
unvalidated: at or past the 600 s limit. That calls for step 3 above, the stop and the report.

### The one run at 10^9 assets (2026-12-07)

With the gate not met, the user asked for one run at full scale to replace the estimate with a
measurement. `deno task crawl --profile`, 9 worker threads, seed 1: **the crawl passed its wall
limit and stopped at 600.0 s,** with 968,686,955 of 990,000,000 reachable assets done (97.8%)
and no completion signal. Resident memory reached 11.16 GB at its highest check, inside the
16 GB limit. Of 13,433,946 URLs also fetched by text, none disagreed with the id path. By
proportion of the assets done, the whole crawl needed about 615 s (unvalidated), the profile's
clock reads included (an estimated 1% to 2%).

Where the loop's 600 s went, by kind of event: links 293 s, done 101 s, waits for a worker
thread 60 s (16,958 of them), batch 43 s, fetched 32 s, acks 14 s, expire 8 s. A fetch found
83.1% of 10.1 billion followed links already seen.

So the one-loop engine fails the limit at full scale, by about 3%. The waits are new at this
scale and look removable, and more trimming is possible; together they might bring a run to
about 500 s, unvalidated, which leaves little room for the work the store will add to a crawl.

## The continuation: the loop split across threads

Approved 2026-12-07, after the run at 10^9 assets. The user chose to split the loop across
threads and to measure two layouts of the fetch work.

### What the planning timed

One-off scripts, each figure unvalidated until the build measures it as tooling:

- A barrier between 8 threads costs 2 to 19 µs a window.
- Threads that meet at a barrier each window do at most 5.0 times one thread's work, at 6
  threads. At 8 to 10 threads they do 4.0 to 4.6 times: some land on slower cores, and every
  window waits for the slowest.
- The crawl's work at 10^9 assets: about 490 core-seconds in the loop, about 1,300 in fetches by
  ids (3.2 µs a page, 0.25 µs a resource) and about 210 in the 1% text checks (59 µs a page).

The estimate: 300 to 450 s at 10^9 assets, unvalidated. The estimates of this deliverable have
run low by up to a factor of two, so the continuation gates on measurements.

### The windowed engine

A second engine beside the one-loop engine, which stays as the full-fidelity reference
(`src/crawl/crawl.ts`: text or ids, one event per link or batched, one thread).

1. **Logical processes.** Each frontier shard, with the worker nodes whose home it is
   (`node % shards`), is one process; the coordination group is one more. A process has its own
   event order (time, then its own sequence) and its own random stream. A batch's whole life
   (request, lease, fetch, done, expiry) stays inside one process.
2. **Threads own processes.** Thread `shard % threads` runs the shard, and thread 0 also runs
   the group. Order and randomness belong to the process, so the same seed gives the same run at
   any thread count, one thread included. That is the engine's main test.
3. **Messages between processes** are a batch's links, their acknowledgments, the group's polls
   and the shards' reports, election requests and activations. Each leaves through an outbox and
   enters the receiver's queue at the next window boundary, in the order (arrival time, sending
   process, its sequence), whether or not sender and receiver share a thread.
4. **Windows of 5 ms of virtual time.** Message delays get a floor of 5 ms, which touches about
   2 in a million draws of a lognormal with a median of 50 ms. Nothing sent in a window arrives
   in it, so threads meet only at window ends, and they skip empty windows. ADR-0002 gets a note
   on the floor and on windows for the crawl.
5. **A batch's links travel as one record per target thread,** all arriving at one time, as
   batched events do in the one-loop engine. The receiver delivers each link under its shard's
   rules. Links for a shard with no owner wait and retry there, unless the sending worker has
   gone offline since. The retry and acknowledgment delays come from a hash of the batch, so
   they do not depend on the layout of threads.
6. **Churn runs on every thread** from the same seed. Churn does not depend on the crawl, so
   all threads agree on which node is online at any instant, with no message.
7. **Shared memory** holds the seen bits, one mailbox ring per pair of threads, and the
   barrier's counters. Several threads now write neighbouring seen bits, so a thread sets a bit
   with `Atomics.or`. A plain read stays safe: bits are only ever added, and a link sent in a
   window arrives after it. Each thread keeps its own key set for non-asset URLs, its own queues
   and its own counters.
8. **Fetch work in two layouts** behind one interface: inline on the loop thread, or on fetch
   threads of the loop thread's own, fed and drained through shared-memory rings so that the
   loop never waits on the event loop. The build measures both at 10^8 assets and makes the
   faster one the default.
9. **Limits and completion.** Thread 0 checks wall time and memory between windows and records
   the group's completion; a shared flag stops every thread at the window's end.

### Its code

| Path | Change |
| --- | --- |
| `src/sim/network.ts`, `src/sim/random.ts` | the 5 ms floor; a stream per process; a delay from a hash |
| `src/sim/window.ts`, `src/sim/mailbox.ts` (new) | the barrier and window clock on shared memory; a ring of records with one writer and one reader |
| `src/crawl/shard_loop.ts` (new) | one thread's loop over its shards: the protocol of `crawl.ts`, with messages to other processes through outboxes. The coordination group runs here too, as a process on thread 0 (grants, polls, reports, completion); the build did not need the separate `group_loop.ts` first planned |
| `src/crawl/link_store.ts`, `src/crawl/stats.ts` (new) | link records held until they arrive in virtual time; a crawl's counts, and their sum over threads |
| `src/crawl/loop_worker.ts`, `src/crawl/windowed.ts` (new) | the thread entry; `runWindowed`, which starts the threads, shares the memory and merges the threads' counts |
| `src/crawl/fetch_ring.ts`, `src/crawl/fetch_ring_worker.ts` (new) | fetch threads over rings, in place of `fetch_pool.ts` and `fetch_worker.ts` |
| `src/crawl/crawl.ts` | back to a plain synchronous loop with inline fetches |
| `src/crawl/frontier.ts` | `Atomics.or` for seen bits |
| `src/crawl/full_scale.ts`, `src/tasks/crawl.ts` | run the windowed engine; `--threads=` for loop threads and `--fetch-threads=` (defaults 3 and 5, the fastest layout measured; the plan first guessed 6 loop threads) |
| `src/crawl/scenarios.ts`, `src/tasks/measure_crawl.ts` | the thread rows run the windowed engine, with the checks below |

### Its validation

1. The windowed engine on 1 thread against 2, 4 and 6 threads: every count identical, with and
   without churn, in tests at 20,000 assets and in `measure:crawl` at 10^6.
2. The windowed engine against the one-loop reference at 10^6 assets, and once at 10^7. Without
   churn: the same assets done and the same outcomes. Under churn: every reachable asset done,
   and a duplicate share within 30% of the reference's, the bound the suite already uses between
   its two event modes.
3. Inline fetches against fetch threads: every count identical.
4. At 10^8 and 10^9 assets: the 1% text sample with zero disagreements, every reachable asset
   done, and bytes fetched within 5 standard errors of the corpus sample.

### Its runs and its gate

Approval of the continuation approved these runs, and each prints its estimate first:

| Run | Expected |
| --- | --- |
| `deno task measure:crawl`, up to four times | about 4 minutes each, under 1.5 GB |
| `deno task measure:crawl --assets=10000000`, once | about 25 minutes, about 6 GB |
| `deno task crawl --assets=100000000`, up to twelve times, across thread counts and both layouts | under 1.5 minutes each, about 4 GB |
| `deno task crawl`, up to four times | 5 to 10 minutes each, 11 to 14 GB |

**The gate before a run at 10^9 assets:** 10^8 assets in 45 s or less. The one-loop engine went
from 64 s to about 615 s, a factor of 9.6, so 45 s projects to about 430 s. If the gate fails,
the fetch work comes next (the top entries of its profile: the read of the seen bits, picking a
link's class, the log-uniform draw), then a stop and a report. The limits do not move.

### What the continuation measured (2026-12-07)

The gate is met, and the limits hold. [ADR-0008](../adr/0008-crawl-at-full-scale.md) carries the
tables; in short:

- **10^8 assets:** 62.8 s with fetches on 6 loop threads, and 43.1 s on 3 loop threads with 5
  fetch threads, against the gate's 45 s. That layout became the default.
- **10^9 assets:** four runs, each with all 990,000,000 reachable assets done and no
  disagreement on 14,303,663 URLs also fetched by text. The three on the final build took
  443.5 s, 434.8 s and 430.5 s, and 13.78, 13.26 and 13.90 GB. The first, one build earlier,
  took 438.0 s and 14.06 GB; its bytes check failed on a fault in the check's own sampler, since
  fixed.
- **The estimate** of 300 to 450 s held, at its upper end.
- **Runs made:** `measure:crawl` at 10^6 assets once on the windowed engine; the crawl at 10^9
  four times; and the crawl at 10^8 thirteen times across layouts, from one-off scripts during
  the build of the engine, which is one more than this plan allowed.
- **The validation at 10^7 assets did not happen.** This plan gave it 25 minutes. By the time
  it started, the text reference measured 31 µs an asset and the suite had grown from 14 crawls
  to 22, so the task printed 44 minutes, and the run started all the same. The user stopped it
  at 29 minutes: the limit of 10 minutes holds for every run, this one included. The task now
  refuses such a run, and validation against the text path rests on 10^6 assets.

## Docs

- ADR-0008 and its row in `docs/adr/README.md`; a note in ADR-0002 on worker threads; ADR-0004's
  cost tables, crawl bullets and techniques row; ADR-0005's seen-set section, its tables measured
  again (the shards of non-asset URLs change, so the counts under churn shift) and its
  consequences.
- `docs/design.md`: the frontier component, the simulation section, the simulation-limits row.
- `docs/requirements.md`: the memory and cores a full-scale crawl needs.
- This plan, and the delivery note `docs/notes/2026-12-07-crawl-at-full-scale.md`; Terms (id path,
  text path, compact key), architecture, `CLAUDE.md`, README, TODO.

## Verification

- `deno task lint` passes. Deliberate faults turn tests red: a class mapped to the wrong verdict
  in the id path, two patterns sharing a key, a result taken for the wrong batch, a missing wait
  for a result, a key set that drops an entry, a limit that does not stop the run.
- The runs above: identical counts wherever the chain says so; three full-scale runs that finish
  every reachable asset inside 10 minutes and 16 GB, with zero sample mismatches.
- `deno task cost` matches ADR-0004 (a test checks it). `deno task measure:churn`: unchanged
  within run-to-run noise.
- To check by hand: ADR-0008 reads as a defensible answer; the `--allow-read=src` grant on
  `crawl` is acceptable; the full-scale table reads clearly.

## Order of work

0. Create `007-crawl-at-full-scale` from `main`.
1. Save this plan; link it; add the deliverable's tasks to `TODO.md`.
2. `drawLinks`, with `linksOf` on top of it and the checksum test.
3. Compact keys and the frontier's structures; the text reference still passes every scenario.
4. `fetch_work.ts`: the fetch by text and by ids, and their comparison tests.
5. The id path inline in the loop; `measure:crawl` at 10^6 assets; time the units in the table
   above as tooling and correct the estimate.
6. The pool and the awaiting loop; the determinism tests; `measure:crawl` three times.
7. `deno task crawl`; the validation run at 10^7 assets.
8. The runs at 10^8 assets and the gate; then the three runs at 10^9.
9. The cost model; ADR-0008; the other docs.
10. `deno task lint`; the `docs-review` and `security-audit` skills; the fault pass; fix findings.
11. Write the delivery note.
12. Stop and report what to check by hand.
13. On request: commit on `007-crawl-at-full-scale`, fast-forward `main`, push both; then a
    closing commit after the GitHub check.
