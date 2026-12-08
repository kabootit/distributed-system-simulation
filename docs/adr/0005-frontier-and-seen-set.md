---
type: ADR
id: "0005"
title: "Frontier and seen-set: shards under a fenced lease, crawling at least once"
description: "The hash of the canonical URL shards the frontier and seen-set, with one owner per shard under a fenced lease. A shard leases batches of URLs to workers and issues a batch again when its lease runs out, so the crawl is at-least-once and tolerates duplicates. A spike crawled every reachable asset in six scenarios, harsh churn included, at a cost of 0 to 1.5% duplicate fetches."
status: active
date: 2026-12-07
---

# ADR-0005: Frontier and seen-set: shards under a fenced lease, crawling at least once

**Status:** Active · **Date:** 2026-12-07

## References

- [Design doc, decisions at a glance](../design.md#decisions-at-a-glance): this ADR decides the
  "Frontier and seen-set" row, one of the two the plan asks to justify explicitly.
- [Project plan, candidate design direction](../plans/2026-11-30-project-plan.md#candidate-design-direction):
  the baseline and its alternatives; and the run variables whose defaults this ADR sets.
- [ADR-0006](0006-coordination-and-completion.md): the group that grants shard leases and records
  completion. [ADR-0007](0007-crawler-rules.md): which links the crawl follows.
- [ADR-0002](0002-simulation-model.md): churn and the network model.
  [ADR-0004](0004-full-scale-by-proxy.md): batched events, which this ADR's spike validates.
- [Deliverable plan](../plans/2026-12-07-crawl-decisions.md) and
  [delivery note](../notes/2026-12-07-crawl-decisions.md).

## Context

The crawl's first goal is consistency: every reachable in-domain asset crawled, once if possible,
with nothing lost when nodes leave. The frontier (URLs found, not yet crawled) and the seen-set
(every URL ever found) are the state that decides it, and they live on nodes that churn. The plan's
baseline is one owner per shard under a lease, tolerating a rare duplicate crawl; its alternative
is a consensus group per shard for exactly-once.

The user chose, in plan mode, to build and measure the baseline under churn and to cost the
alternative in closed form.

The spike (`deno task measure:crawl`, on an Apple M1 Max with Deno 2.9.8, 2026-12-07) runs the
whole crawl on the event queue, from the seed URL to the completion signal, over a corpus of 10^6
assets (990,000 reachable). It runs six scenarios. Two fleets: one scaled to the target's load of
10^4 assets a node (100 nodes, 4 shards), and the full fleet (100,000 nodes, 1,024 shards), which
finishes this small corpus quickly but has the target's number of owners and workers to lose. Two
churn levels: ADR-0002's default (a node online 36 hours on average), and harsh (online 9 minutes,
offline 1). The three runs of the spike gave identical counts. The tables below come from one
more run, later on 2026-12-07, after [ADR-0008](0008-crawl-at-full-scale.md#compact-keys) gave
every URL a compact key: a URL that is not an asset now sits on the shard its own hash names, so
the counts under churn moved a little from the spike's (duplicates under harsh churn were 0.910%
and 0.907% on the scaled fleet and 1.501% on the full fleet), and no conclusion moved with them:

| Scenario | Nodes | Shards | Assets done, of reachable | Fetches | Duplicate fetches | Batches expired | Owner changes | Shard time without an owner | Group retries | Deepest asset | Trap pages | Virtual time | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| scaled fleet, no churn, one event per link | 100 | 4 | 990,000 of 990,000 | 1,464,703 | 0 (0.000%) | 0 | 0 | 0.000% | 0 | 7 | 717 | 1,740 s | pass |
| scaled fleet, no churn, batched events | 100 | 4 | 990,000 of 990,000 | 1,464,671 | 0 (0.000%) | 0 | 0 | 0.000% | 0 | 8 | 685 | 1,750 s | pass |
| scaled fleet, harsh churn, one event per link | 100 | 4 | 990,000 of 990,000 | 1,477,934 | 13,267 (0.898%) | 363 | 10 | 5.648% | 0 | 7 | 683 | 2,420 s | pass |
| scaled fleet, harsh churn | 100 | 4 | 990,000 of 990,000 | 1,478,460 | 13,807 (0.934%) | 366 | 10 | 5.647% | 0 | 7 | 667 | 2,420 s | pass |
| full fleet, default churn | 100,000 | 1,024 | 990,000 of 990,000 | 1,464,699 | 0 (0.000%) | 2 | 0 | 0.000% | 0 | 14 | 713 | 90 s | pass |
| full fleet, harsh churn | 100,000 | 1,024 | 990,000 of 990,000 | 1,486,777 | 22,093 (1.486%) | 1,312 | 250 | 4.180% | 718 | 14 | 707 | 360 s | pass |

A duplicate fetch is a fetch of a URL some worker had fetched before. "Shard time without an owner"
is the share of shard-time in which a shard had no active owner. A scenario passes when the
completion signal comes with every reachable asset done and nothing pending or leased. Group
retries belong to [ADR-0006](0006-coordination-and-completion.md#size); deepest asset and trap
pages to [ADR-0007](0007-crawler-rules.md#the-depth-limit). Fetches exceed assets because about
0.48 other URLs per asset get fetched too: redirects, broken links and trap pages.

What each crawl cost the simulation. A message is a batch, a link, an acknowledgment or a done
report, counted the same in both event modes:

| Scenario | Events | Events per fetch | Messages per fetch | Links sent | Links received | Batches | URLs per batch | Peak pending, share of URLs | Memory at the end | Wall time | Assets per second |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| scaled fleet, no churn, one event per link | 22,000,265 | 15.02 | 14.0 | 10,231,588 | 10,231,589 | 23,618 | 62.0 | 52% | 22 MB | 34.0 s | 29,077 |
| scaled fleet, no churn, batched events | 142,281 | 0.10 | 14.0 | 10,231,495 | 10,231,496 | 23,446 | 62.5 | 50% | 62 MB | 21.6 s | 45,731 |
| scaled fleet, harsh churn, one event per link | 23,182,257 | 15.69 | 14.0 | 10,307,504 | 10,305,432 | 28,857 | 51.2 | 52% | 58 MB | 34.3 s | 28,899 |
| scaled fleet, harsh churn | 188,763 | 0.13 | 13.9 | 10,247,399 | 10,242,852 | 24,950 | 59.3 | 53% | 60 MB | 21.7 s | 45,601 |
| full fleet, default churn | 5,848,990 | 3.99 | 15.3 | 10,231,576 | 10,231,577 | 969,569 | 1.5 | 2% | 363 MB | 35.6 s | 27,818 |
| full fleet, harsh churn | 8,734,631 | 5.87 | 15.5 | 10,564,628 | 10,560,938 | 970,593 | 1.5 | 2% | 499 MB | 37.8 s | 26,194 |

The last three columns are from that one run, and "Memory at the end" is the heap a crawl held
when it ended, uncollected memory included. Links received exceed links sent by one, the seed
URL, when nothing goes wrong. Peak pending is the most URLs waiting at once, as a share of all
URLs the crawl saw.

Batching events cut the events 155-fold and the wall time by about a third: events are not what
the crawl costs. The spike's three runs measured 39,000 to 41,000 assets a second with one event
per link and 47,000 to 49,000 batched; the later run, on the engine as ADR-0008 left it, measured
29,000 and 46,000 without churn. At those rates a crawl of 10^9 assets by URL text would take 7
to 10 hours on one core with one event per link and about 6 batched (projections, unvalidated),
and the memory above scales past the run budget too.
[ADR-0004](0004-full-scale-by-proxy.md#the-cost-model)'s cost model carries the rates, and
[ADR-0008](0008-crawl-at-full-scale.md) is the crawl that brings both down.

What costs is the link work: generating a page's 44 links as text, judging each, and finding the
asset each followed link names. That work depends only on the page, so any thread can do it. The
task times it for 200,000 pages spread evenly over the target-scale corpus, split across worker
threads on this machine's 10 cores (8 performance, 2 efficiency):

| Cores | Pages a second | Links a second | Speedup | Wall time |
| --- | --- | --- | --- | --- |
| 1 | 18,526 | 814,356 | 1.0x | 10.8 s |
| 2 | 35,223 | 1,548,318 | 1.9x | 5.7 s |
| 4 | 63,598 | 2,795,612 | 3.4x | 3.1 s |
| 8 | 104,553 | 4,595,891 | 5.6x | 1.9 s |
| 10 | 110,122 | 4,840,692 | 5.9x | 1.8 s |

Every split found the same 8,791,523 links and followed the same 5,802,693. Across three runs the
10-core speedup was 5.9 to 6.1. The crawl in this spike still runs on one core; the measurement
says what moving the link work to worker threads would buy, about 53 minutes for the link work of
10^9 assets where one core takes 5.4 hours. That is still five times the limit, so
[ADR-0008](0008-crawl-at-full-scale.md#links-as-ids-url-text-on-a-sample) carries links as ids and
keeps this text work for a 1% sample.

## Decision

**The hash of the canonical URL shards the frontier and seen-set, and each shard has one
owner at a time, under a lease with a fencing token. A shard leases its pending URLs to workers in
batches, and a batch whose lease runs out goes back to pending. The crawl is at-least-once: it
never loses a URL, and it tolerates a duplicate fetch, because every write a fetch causes is
idempotent.**

### Shards and owners

- `frontierShards` is 1,024: about 10^6 URLs a shard at the target scale.
- A shard's owner holds its queue and seen-set in memory and serves it while its lease lasts. The
  owner is the first online node in a fixed order of candidates drawn by hash, a stand-in for the
  ring's successors until the placement ADR.
- An owner that goes offline keeps its lease for `shardLease`, 30 seconds: back within that, it
  carries on. Past it, the coordination group grants the shard to the next online candidate under
  a higher fencing token ([ADR-0006](0006-coordination-and-completion.md#duties)), and the new
  owner serves after rebuilding the shard from its log. The spike models that rebuild as a
  10-second delay; the log itself, a stored object like any other, arrives with the store.
- A message to a shard with no active owner gets no answer, and its sender sends it again.

### The seen-set

- Every URL has one state: unseen, pending, leased or done. A link to a URL in any state but
  unseen changes nothing, which is all dedup needs.
- Pending URLs queue by link depth, and a shard leases its shallowest first, so the crawl runs
  breadth-first ([ADR-0007](0007-crawler-rules.md#order)).
- In the simulation a URL is a key: an asset's canonical URL is the asset's id, with one seen bit,
  and any other URL (a redirect, a broken link, a trap page) gets a key made from its shape and
  the number its path carries ([ADR-0008](0008-crawl-at-full-scale.md#compact-keys)). A test
  checks that this decides "new or seen" exactly as a set of URL strings does.

### Batches and their leases

- A worker serves one home shard. Idle, it asks the owner for work and gets up to
  `crawlBatchSize` URLs, 64, leased for `batchLease`, 60 seconds; with nothing pending, the owner
  parks it and wakes it when URLs arrive.
- The worker fetches each URL, sends each link it follows to the shard that owns it, and reports
  the batch done only after an acknowledgment for every link. So no link is ever in flight from a
  finished batch, which termination relies on
  ([ADR-0006](0006-coordination-and-completion.md#the-completion-signal)).
- A batch not reported done when its lease runs out goes back to pending, and another worker
  fetches it again. A worker that comes back from an absence asks for work with nothing in hand,
  and the owner puts the batch it had leased to that worker back at once.
- A fetch that repeats writes the same chunks under the same keys and the same manifest record, so
  a duplicate costs a fetch and nothing else.

### Why not exactly-once

- **Completeness does not need it.** Every scenario crawled all 990,000 reachable assets, harsh
  churn included, where 1,312 batches expired and shards changed owner 250 times.
- **Duplicates cost little.** At default churn the spike saw none: a worker goes offline in the
  middle of a 7-second batch with a chance of about 7 s / 36 h, 0.005% (a closed form). The crawl
  of 10^9 assets under default churn measured 0.003%
  ([ADR-0008](0008-crawl-at-full-scale.md#the-runs-at-109-assets)). Harsh churn, 240 times
  the default rate of leaving, raised duplicates to 0.9% on the scaled fleet and 1.5% on the full
  fleet.
- **No design fetches exactly once.** A worker that goes offline mid-batch may or may not have
  fetched a URL, and nothing can tell which; the URL must go out again. Consensus per shard removes
  only what an owner change costs, not this.
- **A consensus group per shard is less available than a lease here.** A shard under a lease is
  without an owner for about 40 seconds after its owner leaves: 0.03% of the time at default
  churn, by `(shardLease + rebuild) / mean online period`. The spike's default-churn runs were
  too short to lose an owner; the crawl of 10^9 assets lost 21 and measured 0.035%
  ([ADR-0008](0008-crawl-at-full-scale.md#the-runs-at-109-assets)). A fixed group of 5 lacks a majority 0.86% of the time
  ([estimates](../design.md#estimates)), because its members stay offline for hours and a lease
  moves to any online node in seconds. It would also put 5,120 nodes in consensus groups, against
  5 in one.

### Defaults

The run variables this ADR sets, each unvalidated against a real fleet:

| Variable | Default | Why |
| --- | --- | --- |
| `frontierShards` | 1,024 | about 10^6 URLs and 100 workers a shard at the target scale |
| `crawlBatchSize` | 64 | about 7 seconds of fetching, so a lost batch costs little |
| `batchLease` | 60 s | several times a batch's duration, so a slow worker rarely loses its lease |
| `shardLease` | 30 s | long enough to ride out a brief absence, short against the crawl's length |

## Options considered

- **One owner per shard under a fenced lease, at-least-once** (chosen): see
  [Why not exactly-once](#why-not-exactly-once).
- **A consensus group per shard, exactly-once:** not taken; it cannot deliver exactly-once fetches,
  and it is less available under this churn.
- **A fully decentralized frontier (a DHT):** not taken; with no owner to hold a lease table, a
  batch's lease and a clean completion signal both need another mechanism.
- **One event per link in the simulation:** kept as the reference; batched events
  ([ADR-0004](0004-full-scale-by-proxy.md)) run by default. Without churn the two give identical
  counts; under harsh churn, 0.898% and 0.934% duplicates. Batching first undercounted duplicates
  under churn (one event stood for a whole batch's fetches, so a worker that left mid-batch had
  fetched nothing); the batched mode now counts the fetches made by the time the worker left.

## Consequences

- The crawl never loses a URL to churn, and says what churn cost: duplicate fetches, expired
  batches, owner changes and ownerless shard time are all in a run's results.
- Every shard's availability rests on one coordination group for its owner changes.
- The seen-set fits in memory: one bit an asset, and 5 bytes a slot for the other URLs, about 0.48
  per asset, which the spike held as strings
  ([ADR-0008](0008-crawl-at-full-scale.md#compact-keys)).
- The spike's cost was link work on URL text, measured at about 6 times faster on 10 cores and
  still far past the limit. [ADR-0008](0008-crawl-at-full-scale.md) carries links as ids, splits
  the loop across threads and amends
  [ADR-0002](0002-simulation-model.md#time-and-the-event-loop): each thread runs a deterministic
  loop over its shards, and the same seed still gives the same crawl.
- The placement ADR replaces the owner candidates; the store ADRs make the shard log real.
- Re-evaluate if a full-scale run under default churn shows duplicates or ownerless time far from
  the closed forms here, or if a real fleet's churn is much harsher than ADR-0002's.
