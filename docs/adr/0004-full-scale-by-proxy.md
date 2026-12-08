---
type: ADR
id: "0004"
title: "Full scale by proxy: full fidelity when it fits, a validated proxy when it does not"
description: "Each task C measurement runs at full fidelity when a cost model, built on rates measured here, says it fits what remains of a 16 GB, 10-minute run; otherwise it uses a proxy that has passed validation against full fidelity. A spike validates two proxies at full scale: unreadable chunks by sampling against a scan of all 10^9 chunks and exact analysis, and permanent loss by importance sampling against direct simulation at raised rates."
status: active
date: 2026-12-07
---

# ADR-0004: Full scale by proxy: full fidelity when it fits, a validated proxy when it does not

**Status:** Active · **Date:** 2026-12-07

## References

- [Design doc, decisions at a glance](../design.md#decisions-at-a-glance): this ADR decides the
  "Full scale by proxy" row and the "Simulation limits" hard problem.
- [Project plan, simulating the target scale by proxy](../plans/2026-11-30-project-plan.md#simulating-the-target-scale-by-proxy):
  the six techniques, the validation rules, and the run variables `fidelity` and `sliceShare`,
  whose defaults this ADR sets.
- [verify-derived-values.md](../rules/verify-derived-values.md): every number names its technique
  and validation.
- [ADR-0002](0002-simulation-model.md): the event rate and the churn model; this ADR's spike
  changed how churn starts. [ADR-0003](0003-corpus-generator.md): the corpus and its ground truth.
- [Deliverable plan](../plans/2026-12-07-full-scale-by-proxy.md) and
  [delivery note](../notes/2026-12-07-full-scale-by-proxy.md).

## Context

Task D decides which technique produces each task C measurement at full scale (crawl completeness,
dedup correctness, durability under churn, recovery time, read availability, read tail latency),
and the validation that shows it matches full fidelity. The plan lists six techniques that cut cost
without cutting scale: virtual bytes, implicit state, compact state, discrete-event time,
full-fidelity slices and rare-event estimation. The question for each measurement comes first,
though: does it need a proxy at all? ADR-0002 measured about 5 million events a second, and
ADR-0003 a corpus that costs nothing to hold, so some measurements may run whole.

The user made three choices in plan mode: an ADR grounded in a cost model and one spike; full
fidelity wherever the cost model says it fits, so fewer numbers rest on a proxy; and tail latency
in an own log-bucket histogram rather than a library. Planning turned up one adjustment:
importance sampling on "all k holders offline at one instant" gives every hit the same weight, so
it adds nothing over the exact formula. That event gets exact analysis, and importance sampling
goes to permanent loss, the path-dependent rare event the plan names.

The spike, `deno task measure:proxy`, ran on an Apple M1 Max with Deno 2.9.8 on 2026-12-07. It uses
two placeholders for decisions still open, which change the numbers but not the techniques: each
chunk's k copies sit on k distinct nodes drawn uniformly by hash (the placement ADR decides the
real placement), and a lost copy comes back after a fixed repair delay (the repair ADR decides the
real repair). Three runs gave identical tables, as a fixed seed should.

Read availability: the chunks whose k holders are all offline, at three churn snapshots a day apart
after a two-day warm-up, 10^9 chunks each. Counts sum over the snapshots. The closed form takes N
as the chunks and f as the target offline fraction, 0.1. Each gap is the largest at any one
snapshot, in standard errors (SE) of that snapshot's count, and a check needs an expected count of
at least 10:

| k | Scanned, every chunk | Exact analysis | Sampled, scaled | Closed form, N × f^k | Largest gap, scan (SE) | Largest gap, sample (SE) | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 300,822,367 | 301,000,000 | 301,000,000 | 300,000,000 | 1.83 | 1.58 | pass |
| 2 | 30,174,110 | 30,200,000 | 30,100,000 | 30,000,000 | 1.97 | 1.56 | pass |
| 3 | 3,025,078 | 3,030,000 | 3,010,000 | 3,000,000 | 0.17 | 2.21 | pass |
| 4 | 302,664 | 303,000 | 308,000 | 300,000 | 0.94 | 1.78 | pass |
| 5 | 30,429 | 30,400 | 33,600 | 30,000 | 0.65 | 2.57 | pass |
| 6 | 3,089 | 3,050 | 2,000 | 3,000 | 0.76 | 1.12 | pass |
| 7 | 311 | 306 | 100 | 300 | 0.24 | - | pass |
| 8 | 34 | 30.7 | 0 | 30 | 1.25 | - | pass |
| 9 | 5 | 3.07 | 0 | 3 | - | - | too rare to check; exact analysis |
| 10 | 2 | 0.308 | 0 | 0.3 | - | - | too rare to check; exact analysis |

Permanent loss, in chunks lost per billion per year. Direct simulation runs whole chunk lifetimes
(paths); importance sampling runs episodes, a chunk's spell from one lost copy until every copy is
back ([Permanent loss](#permanent-loss)). Raised rates let direct simulation see losses; the target
rates are ADR-0002's `returnEmptyShare` with a placeholder 1-hour repair:

| Setting | Direct simulation (losses of paths) | Importance sampling (losses of episodes) | Closed form | Gap (SE) | Result |
| --- | --- | --- | --- | --- | --- |
| raised: 5% empty, 12 h repair, k = 2 | 321,000,000 ± 7,330,000 (1,911 of 2,000) | 320,000,000 ± 2,540,000 (14,329 of 100,000) | 319,000,000 | 0.07 | pass |
| raised: 5% empty, 12 h repair, k = 3 | 6,780,000 ± 187,000 (1,311 of 20,000) | 7,000,000 ± 50,600 (21,629 of 1,000,000) | 7,070,000 | 1.13 | pass |
| target: 0.1% empty, 1 h repair, k = 2 | - | 11,000 ± 97.8 (12,556 of 1,000,000) | 10,900 | - | no direct reference |
| target: 0.1% empty, 1 h repair, k = 3 | - | 0.424 ± 0.0106 (1,613 of 10,000,000) | 0.411 | - | no direct reference |
| target: 0.1% empty, 1 h repair, k = 4 | - | 1.61 × 10^-5 ± 3.64 × 10^-6 (21 of 10,000,000) | 1.37 × 10^-5 | - | no direct reference |

The target-rate rows show the technique reaching rates no direct run can. They are not durability
results: the repair delay is a placeholder, and the validation passed at raised rates only.

Across the three runs the scans checked 53.6 to 53.7 million chunks a second (56 seconds for the
three snapshots), importance sampling ran 5.42 to 5.58 million episodes a second, and a whole run
took 74 seconds and 239 to 241 MB of resident memory. The snapshots found 10,025, 9,953 and 10,108
of the 100,000 nodes offline.

The spike also changed the churn model. Its first runs found only 9,360 to 9,720 nodes offline at
the snapshots, which traced to how churn started: see [Read availability](#read-availability).
After the fix, three runs of `deno task measure:churn` gave an offline share of 0.1000 for lognormal
downtime (0.0995 before) and 0.1001 for exponential, at 4.62 to 4.76 and 4.92 to 4.96 million
events a second.

## Decision

**Each task C measurement runs at full fidelity when the cost model says its full-scale cost fits
what remains of a default run's budget, 16 GB and 10 minutes; otherwise it runs a proxy that has
passed validation against full fidelity; a number with neither carries "unvalidated at full
scale". Permanent loss, too rare to observe at any affordable cost, comes from exact analysis plus
importance sampling.**

### The rule

- `fidelity` takes `auto` (the default), `full` or `slice`.
- `auto` walks the task C measurements in the plan's order. Each takes full fidelity if its cost fits
  the time and memory the measurements before it left, otherwise its proxy. The run does the work
  either way, and reports itself over budget from the first measurement that fits neither way.
- `full` runs everything at full fidelity, opt-in, printing its expected time and memory first.
- `slice` runs the plan's full-fidelity slices: a share `sliceShare` of nodes and shards message by
  message, always including the busiest, and the rest as aggregate load. Its default, 0.01, gives
  1,000 nodes, unvalidated until a slice runs. No measurement needs slices under `auto` today.
  The crawl uses the same share for its own full-fidelity sample: the URLs it fetches by text as
  well as by ids ([ADR-0008](0008-crawl-at-full-scale.md#links-as-ids-url-text-on-a-sample)).
- The budget is the plan's estimate: 16 GB, and 10 minutes as this ADR's reading of the plan's
  "minutes". Both stay unvalidated until a full run records its own cost.

### The cost model

`deno task cost` prints the model; `test/analysis/cost_test.ts` fails when these tables and the
task's output differ. The tables changed on 2026-12-07, when
[ADR-0005](0005-frontier-and-seen-set.md#context)'s spike measured the crawl: the first version
assumed two events per fetch and one per link, and put the batched crawl at 8 minutes. They
changed again when [ADR-0008](0008-crawl-at-full-scale.md)'s crawl ran at full scale: the crawl's
proxy is now the crawl by ids, at its measured rate and memory. Its inputs, each measured,
configured or assumed:

| Input | Value | Source |
| --- | --- | --- |
| Simulation events a second | 4.53 × 10^6 | measured: `measure:churn`, lowest lognormal run of three |
| Chunks scanned a second | 5.35 × 10^7 | measured: `measure:proxy`, lowest of three runs |
| Importance-sampled episodes a second | 5.42 × 10^6 | measured: `measure:proxy`, lowest of three runs |
| Assets crawled a second by URL text, one event per link | 29,000 | measured: `measure:crawl`, lowest of the recorded runs without churn |
| Crawl memory per asset by URL text, an upper bound: bytes held at a crawl's end over its assets | 499 | measured: `measure:crawl`, highest of the recorded runs |
| Assets crawled a second by ids, on 3 loop threads and 5 fetch threads | 2.25 × 10^6 | measured: `crawl`, slowest of the recorded runs at 10^9 assets |
| Crawl memory per asset by ids: the highest resident memory over the assets | 14.1 | measured: `crawl`, highest of the recorded runs at 10^9 assets |
| Assets in the corpus | 1 × 10^9 | configured: `assetCount` |
| Nodes | 100,000 | configured: `nodeCount` |
| Empty returns per node a day | 0.0006 | configured: ADR-0002 churn |
| Online and offline transitions per node a day | 1.2 | configured: ADR-0002 churn |
| Chunks per asset | 1 | assumed: chunking ADR |
| Copies per chunk, k | 3 | assumed: replication ADR |
| Virtual days a run serves and repairs | 30 | assumed: `serveDuration` |
| Availability snapshots a day | 1 | assumed: this ADR |
| Chunks per sampled snapshot | 1 × 10^7 | assumed: this ADR |
| Importance-sampled episodes | 1 × 10^7 | assumed: this ADR |
| Events per repaired copy: read and write | 2 | assumed: repair ADR |
| Events per client read | 4 | assumed: ingress ADR |
| Client reads a run | 1 × 10^7 | assumed: this ADR |
| Bytes per recorded repaired copy | 16 | assumed: repair ADR |
| Time budget of a default run, in seconds | 600 | assumed: this ADR |
| Memory budget of a default run, in bytes | 1.6 × 10^10 | assumed: this ADR |

Each measurement's full-fidelity cost at full scale, and what `auto` picks:

| Measurement | Full fidelity at full scale | Time | Memory | `auto` picks | Its time | Run so far | Validation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Crawl completeness and dedup correctness | 1 × 10^9 assets | 9.58 h | 499 GB | links as ids on the windowed engine, with 1% of URLs also fetched by text | 7.41 min | 7.41 min, 14.1 GB | ids against text: every count identical at 10^6 assets, no disagreement on the 1% sample at 10^9; the windowed engine against the one loop at 10^6: the same assets, duplicates within 30% (passed, ADR-0008) |
| Durability (replica counts) and recovery time | 1.12 × 10^8 events | 24.6 s | 864 MB | full fidelity | 24.6 s | 7.82 min, 15 GB | none needed: full fidelity, closed form beside |
| Permanent loss (10 observed) | 3.2 × 10^13 events | 81.8 days | 0 B | exact analysis plus importance sampling | 1.85 s | 7.85 min, 15 GB | against direct simulation at raised rates, within 5 SE (passed, this ADR) |
| Read availability | 3 × 10^10 chunk checks | 9.35 min | 100 KB | sampled chunks at each snapshot | 5.61 s | 7.94 min, 15 GB | scan, sample and exact analysis at 10^9 chunks, within 5 SE (passed, this ADR) |
| Read tail latency | 4 × 10^7 events | 8.83 s | 0 B | full fidelity | 8.83 s | 8.09 min, 15 GB | histogram quantiles against sorted latencies, within one bucket (serve path deliverable) |

The two crawls measure memory differently. By URL text, the figure is an upper bound scaled from
10^6 assets: the heap a crawl held when it ended, uncollected memory included. By ids, it is the
process's highest resident memory in a run at 10^9 assets, over the assets.

What the model says:

- **The crawl by URL text does not fit.** With one event per link it takes about 10 hours on one
  core, and batched events, which change no count, bring it to about 6
  ([ADR-0005](0005-frontier-and-seen-set.md#options-considered)). Events are not what costs:
  the time goes to generating each page's 44 links as text and judging each one, 20 to 35
  microseconds an asset. More cores help and are not enough: the link work ran 5.9 to 6.1 times
  faster on this machine's 10 cores, which still leaves 53 minutes.
- **The crawl by ids fits, and takes most of the budget.** Links carried as ids, compact keys and
  a loop split across threads crawl 10^9 assets in 431 to 444 s and 13.3 to 14.1 GB, measured in
  four runs ([ADR-0008](0008-crawl-at-full-scale.md#the-runs-at-109-assets)). The model takes the
  slowest and the largest. That leaves about 2.6 minutes and 1.9 GB of a default run for
  everything after the crawl; by the assumptions below the rest needs 41 s and 0.9 GB, so the
  whole run comes to about 8.1 minutes and 15 GB (unvalidated: only the crawl has run).
- **Durability and recovery fit whole:** about 60 empty returns a day, each with tens of thousands
  of copies to repair, take seconds.
- **Permanent loss never fits:** observing 10 losses at k = 3 would take months of simulation, so it
  comes from importance sampling, validated here.
- **Read availability fits alone but not after the crawl.** A scan of every chunk at 30 daily
  snapshots takes about 9 minutes, so `auto` samples, a proxy validated here; `fidelity` `full`
  scans. Holder lists computed from the placement, rather than stored, keep it at 100 KB: stored,
  10^9 chunks × 3 holders × 4 bytes would take 12 GB.
- **Assumptions still carry the rest.** The events per read and repair, the chunks per asset and k
  are guesses until the store, the serve path and the repair loop measure them; each build step
  replaces its assumptions with measurements and reruns `auto`. The crawl's own assumption was off
  by a factor of 40.

### Techniques per measurement

How each measurement uses the plan's six techniques, and the validation that lets its numbers
count. A row validated "here" passed in this ADR's spike; the others validate in the deliverable
that builds the measurement, and stay "unvalidated at full scale" until then:

| Measurement | Techniques | Validation | Tolerance |
| --- | --- | --- | --- |
| Crawl completeness, dedup correctness | virtual bytes; implicit state (the corpus, ADR-0003, and each link as its draw, with no URL text); compact state (compact keys, seen bits, typed-array queues); discrete-event time with batched events, on several threads in step; a full-fidelity sample (1% of URLs also fetched by text) | batched against one event per link at 10^6 assets (passed, [ADR-0005](0005-frontier-and-seen-set.md#options-considered)); ids against text, the windowed engine against the one loop, and its threads against one thread (passed, [ADR-0008](0008-crawl-at-full-scale.md#what-validates-a-run)); ground truth from the corpus | identical counts where draws are the same; the same assets and outcomes across engines, and duplicates within 30% under churn; no disagreement on the sample |
| Durability, recovery time | virtual bytes; implicit placement plus sparse records of moved and lost copies; compact state; discrete-event time | full fidelity is the reference; closed-form estimates beside | none needed |
| Permanent loss | rare-event estimation: importance sampling of episodes, exact analysis beside | importance sampling against direct simulation at raised rates (here) | 5 combined standard errors |
| Read availability | implicit placement; exact analysis from the fleet's state; sampled chunks under `auto` | scan of every chunk, sample and exact analysis at 10^9 chunks (here) | 5 standard errors |
| Read tail latency | discrete-event time; the log-bucket histogram | histogram quantiles against sorted latencies | one bucket, 1% |

### Read availability

- A chunk is unreadable at an instant when all its k holders are offline. With holders drawn
  uniformly without repeats, the exact chance, given that `o` of `n` nodes are offline, is
  `(o / n) × ((o - 1) / (n - 1)) × ...` over k factors. The reported availability uses this at each
  snapshot.
- One pass scans every k from 1 to 10 at once: it counts each chunk's holders in draw order up to
  the first online one, about 1.1 hash draws a chunk at f = 0.1.
- A check needs an expected count of at least 10 at a snapshot. The scan of 10^9 chunks reaches
  that up to k = 8, and a sample of 10^7 chunks up to k = 6; both agree with exact analysis
  wherever they reach. At k of 9 and 10 the counts are too small to check, and the number comes
  from exact analysis alone, as the rule for rare events asks.
- **The spike found a fault in how churn started.** Its first runs showed 0.094 to 0.097 of nodes
  offline at the snapshots, below the long-run 0.1. Each node offline at time 0 drew a fresh
  offline period, but a node offline at a random instant sits partway through a length-biased
  one, about 9.5 times longer on average at spread 1.5. Starting nodes came back too soon: the
  offline share fell to 0.073 within six virtual hours and took four to six days to recover, past
  the two-day warm-up. `runChurn` now starts each offline node partway through a length-biased
  period ([ADR-0002](0002-simulation-model.md#churn-and-returning-nodes)), and the share holds
  0.098 to 0.102 from the first hours; a test checks day one.
- **The closed form N × f^k is an estimate, not the answer.** An instant's offline share moves
  around 0.1 (0.0995 to 0.1011 at the three snapshots), and the difference compounds with k: the
  exact count sits 0.3% above the closed form at k = 1 and 3% above at k = 10. Availability comes
  from each snapshot's own offline count.

### Permanent loss

- The fleet loses a chunk when every copy is gone at once. A copy goes when its holder returns empty
  (`returnEmptyShare`) and comes back after the repair delay.
- **Episodes.** An episode starts when one copy has just gone and the other holders sit in their
  long-run state, and ends when every copy is back or all are gone. Episodes start at the rate
  k × λ × (1 - q)^k, with λ a holder's empty-return rate and q the share of time a copy awaits
  repair; the loss rate is that rate times the chance an episode ends in loss.
- **Importance sampling.** Inside an episode, a return comes back empty with chance 0.5 instead of
  the true share, and each episode carries the likelihood ratio of its draws as a weight. The
  weighted mean of the losses estimates the chance, with a standard error from the weights.
- **Direct simulation** of whole chunk lifetimes, ten years each, is the reference; it sees losses
  only at raised rates, where the two agree.
- **The closed form** k × λ × (1 - q) × q^(k-1) treats empty returns as a Poisson process and sits
  beside them, within 15% of importance sampling at every setting.

### Tail latency

- Latencies go into a fixed-size histogram with logarithmic buckets, each 2% wide, so a quantile
  read from it is within 1% of the true value. Counts are exact, two histograms merge by adding,
  and about 1,400 buckets span 1 µs to 11 days. No library.
- A run reports a quantile p only when its reads put at least 10 above it, `reads × (1 - p) ≥ 10`:
  10^7 reads support p99.9999. The worst case reported is the largest latency seen, labeled with
  the number of reads.
- The serve path's deliverable builds it and validates it against sorted latencies.

## Options considered

- **Full fidelity when it fits** (chosen, the user's choice). **Slices for every measurement, the
  plan's first default:** not taken; it puts a proxy behind every number even where the whole
  system fits.
- **A budget walked in task C order** (chosen). **Each measurement against the whole budget:** not
  taken; a run holds every measurement at once, so the budget is the run's.
- **Importance sampling of permanent loss** (chosen). **Importance sampling of one instant's
  unreadability:** not taken; every hit carries the same weight, so it equals the exact formula.
  **Biasing every return over a chunk's whole lifetime:** not taken; hundreds of unbiased returns a
  year multiply the weights' spread, where episodes bias only the few that matter.
- **Exact analysis from each snapshot's offline count** (chosen). **The closed form from the
  long-run share:** kept beside, not used; see [Read availability](#read-availability).
- **Holders computed from the placement** (chosen). **Stored holder lists:** 12 GB at k = 3.
- **A normal check at any count:** not taken; below an expected count of 10 a 5-standard-error
  check fails on ordinary Poisson noise, so exact analysis covers those counts.
- **An own log-bucket histogram** (chosen, the user's choice). **A quantile-sketch library
  (t-digest, DDSketch):** not taken; a fixed-bucket histogram is about 30 lines, exact in its counts,
  and adds no dependency.

## Consequences

- Every reported number has a technique and a validation, chosen by the rule, and `deno task cost`
  shows why.
- A build step that measures its own cost reruns the model; a measurement may move between full
  fidelity and its proxy as the assumptions give way to measurements.
- The batching validation passed in ADR-0005's spike. The serve path's deliverable owes the
  histogram's, and its numbers stay "unvalidated at full scale" until that passes.
- The crawl fits a run's budget since [ADR-0008](0008-crawl-at-full-scale.md), and uses about
  three quarters of its time and seven eighths of its memory. Each later component must show
  its cost against what remains.
- The placement and repair placeholders in `src/proxy/` give way to the placement and redundancy
  ADRs; the techniques stay, and the spike reruns with the real models.
- Re-evaluate if a measurement's cost model and its measured cost differ by more than a factor of
  two, if a proxy fails its validation, or if the budget changes.
