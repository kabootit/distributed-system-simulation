---
type: ADR
id: "0008"
title: "The crawl at full scale: links as ids, compact keys, a loop split across threads"
description: "A crawl of 10^9 assets must finish inside 10 minutes and 16 GB on one machine, and both limits are hard. Links travel as ids with URL text on a 1% sample, URLs are compact keys, and the crawl loop runs on several threads that meet between windows of virtual time, with fetch work on threads of its own. Three runs at 10^9 assets finished every reachable asset in 431 to 444 s and 13.3 to 13.9 GB, with no disagreement between ids and text on 14.3 million sampled URLs."
status: active
date: 2026-12-07
---

# ADR-0008: The crawl at full scale: links as ids, compact keys, a loop split across threads

**Status:** Active · **Date:** 2026-12-07

## References

- [Deliverable plan](../plans/2026-12-07-crawl-at-full-scale.md): the limits, the first design,
  the run that failed it, and the continuation. [Delivery note](../notes/2026-12-07-crawl-at-full-scale.md).
- [ADR-0005](0005-frontier-and-seen-set.md), [ADR-0006](0006-coordination-and-completion.md) and
  [ADR-0007](0007-crawler-rules.md): the crawl's protocol and rules, which this ADR keeps and runs
  faster. ADR-0005's spike is the full-fidelity reference here.
- [ADR-0004](0004-full-scale-by-proxy.md): the cost model, which had the crawl far over budget, and
  `sliceShare`, the share of URLs this ADR also fetches by text.
- [ADR-0002](0002-simulation-model.md#time-and-the-event-loop): the simulation model, which this
  ADR amends: message delays get a floor, and the crawl's loop may run on several threads.
- [ADR-0003](0003-corpus-generator.md): the corpus, whose link draws the id path reads directly.

## Context

The user set two limits for this deliverable, both hard: a crawl of 10^9 assets finishes in 10
minutes of wall time and 16 GB of resident memory on this machine (an Apple M1 Max, 8 performance
and 2 efficiency cores, 64 GB). A crawl that passes a limit stops and fails. Neither limit moves,
and a smaller run scaled up does not count.

ADR-0005's spike crawled 10^6 assets by URL text at 29,000 to 49,000 assets a second on one
core, and held hundreds of bytes an asset. At those rates 10^9 assets would take 6 to 10 hours
and far more than 16 GB (projections, unvalidated). Its time went to URL text: generating each
page's 44 links as hrefs and judging each one.

The first design of this deliverable kept one loop that decides and moved the fetch work to
worker threads. It was correct and too slow. Each run below is `deno task crawl` with seed 1, on
the target's fleet of 100,000 nodes and 1,024 shards under default churn:

| Engine | Assets | Wall time | Resident memory | Assets done, of reachable | URLs also fetched by text | Disagreements | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| one loop, fetches on 9 threads | 10^8 | 64 s | 3.2 GB | 99,000,000 of 99,000,000 | 1,444,679 | 0 | pass |
| one loop, fetches on 9 threads | 10^9 | stopped at 600.0 s | 11.16 GB | 968,686,955 of 990,000,000 | 13,433,946 | 0 | **fail** |

The loop's own thread was the limit: an earlier build took the same 74 s at 10^8 assets on 5, 7
and 9 worker threads. A sampling profile of that thread (V8's, through `node:inspector`, in a
one-off script) was flat, with no entry above 10%, so trimming alone could not buy the missing
time and leave room for the work the store will add to a crawl. The user chose to split the loop
across threads.

## Decision

**The crawl carries links as ids and checks them against URL text on a 1% sample, holds every URL
as a compact key, and runs its loop on several threads that each simulate some of the frontier's
shards and meet between windows of virtual time. Fetch work runs on threads of its own. The same
seed gives the same crawl on any number of threads.**

### Links as ids, URL text on a sample

- The corpus draws each link as a class and a few numbers, then renders an href
  ([ADR-0003](0003-corpus-generator.md)). The **id path** reads the draws and skips the text: each
  draw maps straight to what the crawler's rules do with a link of that class, a key to follow or
  a reason to skip.
- The mapping comes from the rules themselves. Once per crawl, `idRulesFor` builds one href of
  each shape, judges it with `judgeLink`, and records the verdict. It throws for a set of rules
  the id path cannot stand for.
- The **text path** (href, `judgeLink`, `respond`, `judgeResponse`) stays the reference. A share
  of fetched URLs, `sampleShare` (0.01, ADR-0004's `sliceShare`), chosen by a hash of the key,
  goes through both paths. The two must agree exactly: the same outcome, the same followed keys
  in the same order, the same skip counts. One disagreement fails the run.
- A test compares the two paths on every URL of a 100,000-asset crawl, and under rules that
  change the verdicts.

### Compact keys

- A URL is two small numbers and no text: an asset's canonical URL is its id, and each other
  shape website.com emits (`/missing/<n>`, `/r/<target>`, `/rc/<hops>/<target>`,
  `/calendar/<year>-<month>` and the rest) is a code for the shape and the number its path
  carries. A path gets a key only when the key writes the same path back, so two URLs never share
  a key. A URL of no known shape keeps its text in a table.
- A URL's shard is a hash of its key. For a URL that is not an asset the shard now depends on the
  URL alone, where the spike numbered such URLs in order of first sight.
- The frontier holds one seen bit an asset, an open-addressing set of 5 bytes a slot for the other
  keys, and pending URLs in chunked typed-array queues by shard and depth. Nothing is an object
  per URL.

### Fetches read the seen bits

- A fetch reads the frontier's seen bits and sends a link to an asset already seen in a short
  form: its shard alone, 2 bytes, to count. Only a link that may be new travels as a key. 82.8%
  of the 10.2 billion followed links take the short form at 10^9 assets.
- The frontier only ever adds seen bits, and a link arrives after the window its sender sent it
  in, so a stale read costs a lookup and never a wrong count. How many links take the short form
  depends on when each fetch ran, so that one figure is not part of what two runs must agree on.

### The windowed engine

The one-loop engine (`src/crawl/crawl.ts`) stays, as the reference: text or ids, one event per
link or batched events, one thread. The windowed engine (`src/crawl/windowed.ts`,
`src/crawl/shard_loop.ts`) runs the same protocol with batched events and ids:

- **Processes.** Each frontier shard, with the worker nodes whose home it is (`node % shards`),
  is one process, and the coordination group is one more. A process has its own random stream and
  its own count of what it sends. A batch's whole life (request, lease, fetches, done report,
  expiry) stays inside one process.
- **Threads.** Loop thread `shard % threads` runs the shard, and thread 0 also runs the group and
  keeps the limits. Order and randomness belong to the process, so what a process does depends
  on the seed and never on which thread runs it.
- **Windows.** No message takes less than 5 ms ([the floor](#what-changes-in-the-simulation-model)).
  So within a window of 5 ms of virtual time nothing sent arrives, and every thread can run its
  own events with no word from the others. Threads meet at a barrier twice a window: once after
  writing what their processes sent, once after reading it. They skip windows in which no thread
  has an event. A process that tried to send with a shorter delay would break this, so the
  engine throws on one.
- **Messages.** A batch's links, their acknowledgments, the group's polls, the shards' reports,
  and requests and grants of ownership cross between processes as records in mailboxes, one
  mailbox per ordered pair of threads, in shared memory. The receiver merges its mail in the order
  (arrival time, sending process, that process's sequence number), whether or not sender and
  receiver share a thread.
- **A batch's links** travel as one record per target thread and arrive at one time, as batched
  events do in the one loop. Links for a shard with no owner wait at the receiver and try again.
  The delays of those tries and of the acknowledgment come from a hash of the batch, so they do
  not depend on the layout of threads. The receiver drops a record whose sending worker has gone
  offline since sending it, as the one loop drops the links of a batch its worker abandoned: the
  batch goes out again, and the next worker sends the links anew.
- **Churn** runs on every thread from the same seed. Churn does not depend on the crawl, so all
  threads agree on which node is online at any instant, with no message.
- **Shared memory** holds the seen bits, the mailboxes and the barrier's counters. Several
  threads write neighbouring seen bits, so a thread sets one with `Atomics.or`; reads stay plain.
  Each thread keeps its own queues, its own set of non-asset keys and its own counts, and the
  crawl's counts are the threads' counts added up.

### Fetch threads

- A fetch depends only on the key and its depth, so any thread can do it. Loop threads must not
  stall on a window that happens to hold many pages: every other loop thread waits at the barrier
  for the slowest.
- Each loop thread shares a table of 64 slots with all the fetch threads. It gathers the batches
  that reach their workers into groups of up to 512 URLs, and any idle fetch thread takes a group,
  fetches it and leaves the result in its slot. A batch's fetches end seconds of virtual time
  after it reached its worker, so the result is nearly always back when the loop asks; when it is
  not, the loop thread waits. Slots change hands by atomic state changes in shared memory, so no
  thread waits on an event loop.
- The default layout is 3 loop threads and 5 fetch threads, the fastest measured on this
  machine's 10 cores ([the layouts](#the-layouts-at-108-assets)). `--fetch-threads=0` makes each
  loop thread do its own fetches.

### The limits

`deno task crawl` prints its expected time and memory, runs the crawl, and exits 0 only when the
run passes. Loop thread 0 reads the wall clock every window and resident memory every 256
windows; past 600 s or 16 GB it raises a flag in shared memory, every thread stops at the
window's end, and the run fails. `--assets=`, `--threads=` and `--fetch-threads=` change the
scale and the layout, never the limits.

The 10 minutes hold for every run, not only this one. `deno task measure:crawl` prints its
expected time, does not start a run it expects to pass 600 s, and gives its crawls what remains
of the 600 s as their wall limit.

### What changes in the simulation model

Two amendments to [ADR-0002](0002-simulation-model.md), noted there:

- **A floor of 5 ms on message delays.** The delay stays lognormal with a median of 50 ms and a
  spread of 0.5; a draw below 5 ms becomes 5 ms. That touches about 2 draws in a million (the
  lognormal's lower tail at 4.6 standard deviations, a closed form).
- **The crawl's loop may run on several threads.** Each thread is still a deterministic
  discrete-event loop, and the threads advance in step, window by window. The windowed engine
  gives every process its own `network` stream, where the one loop has one stream for all, so the
  two engines draw different delays and agree on what a crawl gets right, not on every count.

### What validates a run

Each step compares against the one before it, so the full-scale numbers rest on the spike's
full-fidelity crawl:

1. One event per link against batched events, by text, at 10^6 assets: the same assets and
   outcomes ([ADR-0005](0005-frontier-and-seen-set.md#options-considered)).
2. The id path against the text path in the one loop: every count identical, churn included,
   since keys, shards and random draws are the same.
3. The windowed engine on one thread against the one loop by ids. Without churn: the same assets
   and outcomes. Under churn: every reachable asset done, and duplicate fetches within 30% of the
   one loop's, the bound the test suite already holds the two event modes to.
4. The windowed engine on several loop threads, and with fetch threads, against itself on one
   thread: every count identical. What the layout or the machine decides stays out: time and
   memory, the simulation's own event count, the links that took the short form, and how many
   URLs the fetch threads also fetched by text.
5. At 10^8 and 10^9 assets, inside the run: the 1% text sample with no disagreement, every
   reachable asset done, the completion signal with nothing pending or leased, and the bytes
   fetched within 5 standard errors of the mean size of 2,000,000 assets sampled from the corpus.

`deno task measure:crawl` runs steps 1 to 4: the six scenarios of ADR-0005 by text, then each of
the four batched ones by ids in the one loop, in the windowed engine on one thread, on 3 loop
threads, and on 3 loop and 5 fetch threads. At 10^6 assets (2026-12-07, seed 1) all 22 crawls
finished every one of 990,000 reachable assets, and every check held. The rows by ids, with what
each had to reproduce:

| Scenario | Engine and threads | Must reproduce | Found | URLs also fetched by text | Disagreements |
| --- | --- | --- | --- | --- | --- |
| scaled fleet, no churn | one loop | the run by text | every count identical | 14,660 | 0 |
| scaled fleet, no churn | windowed, 1 thread | the one loop by ids | the same assets and outcomes | 14,660 | 0 |
| scaled fleet, no churn | windowed, 3 loop threads | windowed on 1 thread | every count identical | 14,660 | 0 |
| scaled fleet, no churn | windowed, 3 loop and 5 fetch threads | windowed on 1 thread | every count identical | 14,660 | 0 |
| scaled fleet, harsh churn | one loop | the run by text | every count identical | 14,716 | 0 |
| scaled fleet, harsh churn | windowed, 1 thread | the one loop by ids | every asset; duplicates 0.946% against 0.934% | 14,721 | 0 |
| scaled fleet, harsh churn | windowed, 3 loop threads | windowed on 1 thread | every count identical | 14,721 | 0 |
| scaled fleet, harsh churn | windowed, 3 loop and 5 fetch threads | windowed on 1 thread | every count identical | 14,911 | 0 |
| full fleet, default churn | one loop | the run by text | every count identical | 14,660 | 0 |
| full fleet, default churn | windowed, 1 thread | the one loop by ids | every asset; no duplicates in either | 14,660 | 0 |
| full fleet, default churn | windowed, 3 loop threads | windowed on 1 thread | every count identical | 14,660 | 0 |
| full fleet, default churn | windowed, 3 loop and 5 fetch threads | windowed on 1 thread | every count identical | 14,660 | 0 |
| full fleet, harsh churn | one loop | the run by text | every count identical | 14,864 | 0 |
| full fleet, harsh churn | windowed, 1 thread | the one loop by ids | every asset; duplicates 1.424% against 1.486% | 14,848 | 0 |
| full fleet, harsh churn | windowed, 3 loop threads | windowed on 1 thread | every count identical | 14,848 | 0 |
| full fleet, harsh churn | windowed, 3 loop and 5 fetch threads | windowed on 1 thread | every count identical | 14,876 | 0 |

With fetch threads the count of URLs also fetched by text differs under churn: a fetch thread
may fetch a batch whose worker then leaves, and the loop never asks for that result.

The plan also called for this suite once at 10^7 assets. That run did not finish: its six crawls
by text alone need about 31 minutes, the user's limit of 10 minutes holds for every run, and the
user stopped it at 29 minutes with no crawl table printed. So the comparison against the full
text path rests on 10^6 assets, and above that on the 1% sample inside each run. The task now
refuses a run it expects to pass 10 minutes.

### The layouts at 10^8 assets

What decided the default layout. Each row is one full-scale run of the windowed engine at 10^8
assets, seed 1, made from a one-off script during the build of the engine; every row finished
99,000,000 of 99,000,000 assets with no disagreement on the 1.44 million URLs also fetched by
text. An earlier build took 76.5 s on 6 loop threads with no fetch threads.
`deno task crawl --assets=100000000 --threads=<loop> --fetch-threads=<fetch>` repeats any of
them:

| Loop threads | Fetch threads | Wall time |
| --- | --- | --- |
| 4 | 0 | 73.0 s |
| 6 | 0 | 62.8 s |
| 2 | 6 | 51.1 s |
| 3 | 5 | 43.1 s |
| 3 | 6 | 49.8 s |
| 4 | 5 | 45.8 to 48.7 s, three runs |
| 4 | 6 | 48.7 s |
| 5 | 4 | 51.7 s |
| 5 | 5 | 49.1 s |
| 6 | 4 | 51.4 s |

More loop threads do not help past 3 or 4: threads that meet at a barrier every window wait for
the slowest, and in a one-off measurement of the barrier alone they did at most 5.0 times one
thread's work, at 6 threads, and 4.0 to 4.6 times at 8 to 10, where some threads land on the
efficiency cores. Loop threads that do their own fetches are slower still, because a window's
pages land unevenly.

### The runs at 10^9 assets

`deno task crawl` on 2026-12-07: seed 1, 100,000 nodes, 1,024 shards, default churn, 3 loop
threads and 5 fetch threads, on an Apple M1 Max with Deno 2.9.8. Run 1 came one build before
runs 2 to 4, with `--profile` on. After run 4 the engine gained one check, which throws on a
message sent with a delay shorter than a window; it changes no count, and no run at this scale
has carried it:

| Run | Wall time, of 600 s | Resident memory at its highest check, of 16 GB | Assets done, of reachable | URLs also fetched by text | Disagreements | Bytes fetched, against the corpus sample | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 438.0 s | 14.06 GB | 990,000,000 of 990,000,000 | 14,303,663 | 0 | 85.220 TB; see below | see below |
| 2 | 443.5 s | 13.78 GB | 990,000,000 of 990,000,000 | 14,303,663 | 0 | 85.220 TB against 84.956 ± 0.589 TB, 0.4 standard errors | pass |
| 3 | 434.8 s | 13.26 GB | 990,000,000 of 990,000,000 | 14,303,663 | 0 | 85.220 TB against 84.956 ± 0.589 TB, 0.4 standard errors | pass |
| 4 | 430.5 s | 13.90 GB | 990,000,000 of 990,000,000 | 14,303,663 | 0 | 85.220 TB against 84.956 ± 0.589 TB, 0.4 standard errors | pass |

Run 1 passed both limits and every crawl check, and the task still exited 1: its bytes check
read 6.3 standard errors. The check was wrong, not the crawl. Its sampler took a hash modulo
the number of assets, which picks low ids, the pages, too often. The sampler now scales the
hash, and runs 2 to 4 carry the corrected check.

All four runs counted the same crawl, as one seed should:

| Count | Value |
| --- | --- |
| Fetches | 1,429,906,071 |
| Duplicate fetches | 49,426 (0.003%) |
| Batches, and batches whose lease ran out | 33,542,775 and 1,409 |
| Shard owner changes, and shard time without an owner | 21 and 0.035% |
| Links sent, and received | 10,198,805,334 and 10,198,800,293 |
| URLs that are not assets | 439,856,645 |
| Deepest asset, and trap pages stored | 12 and 648 |
| Most URLs pending at once, as a share of all URLs | 49% |
| Completion signal | at 2,370 s of virtual time, with nothing pending or leased |
| The simulation's events | 316,572,800 |

What the machine decided varied between runs: 8,439,783,862 to 8,439,805,600 links took the
short form, and a loop thread waited for a fetch thread 14,700 to 16,504 times.

Two of ADR-0005's closed forms now have a measurement at full scale beside them: duplicates at
default churn, 0.005% by the closed form and 0.003% measured, and shard time without an owner,
0.03% and 0.035%.

Where loop thread 0's time went in run 1, by phase of a window: its own events 264.9 s, waiting
at the barrier 133.2 s, reading mail 27.2 s, handing batches to the fetch threads and taking
results 12.4 s.

## Options considered

- **Links as ids with the text path on a sample** (chosen). **URL text for every link:** kept as
  the reference up to 10^7 assets; at 10^9 it is 5.4 hours of link work on one core and 53 minutes
  on ten ([ADR-0005](0005-frontier-and-seen-set.md#context)).
- **Compact keys** (chosen). **URLs as strings:** not taken; 0.48 non-asset URLs an asset as
  strings were most of the spike's 347 bytes an asset.
- **A loop split across threads, in step by windows** (chosen): conservative synchronization,
  with the delay floor as its lookahead. It is deterministic at any thread count, which is the
  engine's main test.
- **One loop that decides, with fetch work on threads:** built first, correct, and stopped by the
  wall limit at 10^9 assets with 97.8% of the crawl done. It stays as the reference engine,
  without its threads.
- **More trimming of the one loop:** not taken; its profile was flat, and the best estimate, about
  500 s (unvalidated), left no room for the store's work.
- **Optimistic synchronization (threads run ahead and roll back):** not taken; rollback needs
  every piece of state to be restorable, and the frontier at 10^9 assets has no memory to spare
  for saved states.
- **Windows longer than the shortest delay:** not taken; a message could then arrive inside the
  window of its sending, and threads would need to exchange it mid-window.
- **Loop threads that do their own fetches:** kept as `--fetch-threads=0`; measured at 62.8 s
  against 43.1 s at 10^8 assets.
- **A crawl of a sample of the shards, scaled up** (ADR-0004's slices): not taken; the user's
  limit is on a crawl of every asset.

## Consequences

- A crawl of 10^9 assets fits both limits on this machine, with 26% of the time and 12% of the
  memory to spare at the worst of four runs (443.5 s, 14.06 GB). The memory margin is the thin
  one: anything that adds bytes per URL to the crawl must first find them.
- ADR-0004's cost model carries the measured crawl, and a default run no longer starts over
  budget.
- The crawl's results no longer depend on how many threads ran it, and a test holds the engine to
  that. They do depend on the engine: the one loop and the windowed engine draw different delays,
  and agree on assets, outcomes and the share of duplicates.
- The layout of 3 loop threads and 5 fetch threads fits this machine. Another machine wants its
  own measurement, with `--threads=` and `--fetch-threads=`.
- Tasks that start threads hold `--allow-read=src`, which worker threads need to load their
  modules, and nothing else.
- The text path at full scale runs on 1% of URLs. Page bytes, which would let the crawl parse
  real HTML, are a later deliverable, and will have to fit the same limits.
- The store, the manifest and the repair loop add work to every fetch. Each must show its cost
  against what remains of the limits before it joins the crawl.
- Re-evaluate if a run at full scale comes within 5% of either limit on this machine, if the id
  path and the text path ever disagree, or if a later component needs messages faster than 5 ms.
