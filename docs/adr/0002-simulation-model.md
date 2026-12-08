---
type: ADR
id: "0002"
title: "Simulation model: discrete-event time, a typed-array fleet, renewal churn"
description: "The simulation runs as one deterministic discrete-event loop in virtual microseconds over a fleet held in typed arrays; nodes churn as an alternating renewal process with heavy-tailed downtime, and a small share of returns comes back empty. A spike measured about 4.7 to 5.4 million churn events a second and 50 bytes a node at 100,000 nodes."
status: active
date: 2026-11-30
---

# ADR-0002: Simulation model: discrete-event time, a typed-array fleet, renewal churn

**Status:** Active · **Date:** 2026-11-30

## References

- [Design doc, decisions at a glance](../design.md#decisions-at-a-glance): this ADR decides the
  "Simulation model" and "A returning node's data" rows.
- [Project plan, simulation mandate](../plans/2026-11-30-project-plan.md#simulation-mandate):
  task A, and the run variables whose defaults this ADR sets.
- [Deliverable plan](../plans/2026-11-30-simulation-model.md) and
  [delivery note](../notes/2026-11-30-simulation-model.md): the spike and its measurements.

## Context

The simulation must stand for 100,000 unreliable nodes on one machine, deterministically, fast
enough that full-scale runs finish in minutes. Task A decides how time passes, what each node holds,
how nodes come and go, and how messages travel. The plan's premise sets the frame: about 10% of
nodes offline at any instant, failures independent, every offline node eventually returning, no
bandwidth limit.

Two choices belong to the user, and the deliverable plan records them: a returning node usually
keeps its data, but a configurable share comes back empty, so runs actually test durability; and
offline periods are heavy-tailed by default, with an exponential preset that matches the
closed-form estimates.

A spike built the model's core (seeded random streams, the event queue, the fleet and its churn)
and measured it at the target scale on an Apple M1 Max with Deno 2.9.8, through
`deno task measure:churn`. Four runs on 2026-11-30 gave the same deterministic results; the table
shows the fourth, the only one with the last column, which the task gained after the first three.
The offline share counts node-time after a two-day warm-up, and the state bytes cover the fleet's
arrays and the event queue; [Node state](#node-state) and
[Churn and returning nodes](#churn-and-returning-nodes) explain both:

| Downtime | Nodes | Virtual days | Events | Wall time | Events per second | State bytes per node | Resident memory | Offline share | Returns empty | Nodes under 100 MB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| lognormal | 100,000 | 30 | 3,611,076 | 0.77 s | 4,713,495 | 50 | 43 MB | 0.0995 | 1,828 of 1,805,544 | 763 |
| exponential | 100,000 | 30 | 3,605,136 | 0.67 s | 5,383,219 | 50 | 55 MB | 0.1001 | 1,811 of 1,802,624 | 763 |

Across the four runs, throughput stayed between 4.71 and 4.83 million events a second for
lognormal downtime, and between 5.35 and 5.38 million for exponential.

## Decision

**The simulation is one deterministic, single-threaded discrete-event loop in virtual
microseconds, over a fleet held as a struct of typed arrays. Nodes churn as an alternating renewal
process, with lognormal offline periods by default, and a returning node comes back empty with a
small configurable probability.**

### Time and the event loop

- One loop takes the earliest event from a binary min-heap and handles it; nothing happens between
  events, so idle virtual time costs nothing.
- Virtual time is a float64 count of microseconds, exact up to 2^53 µs, about 285 years.
- The heap orders events by time, then by insertion order, so events at the same time come out in
  the order they went in.
- The queue keeps its events in parallel typed arrays (time, insertion counter, kind, node), and
  the loop reuses one event record, so the hot path allocates nothing per event.
- Amended 2026-12-07 by [ADR-0008](0008-crawl-at-full-scale.md#the-windowed-engine): the crawl at
  full scale runs several such loops, one per thread, each over some of the frontier's shards.
  The threads advance in step through windows of 5 ms of virtual time and exchange messages
  between windows, and the same seed gives the same crawl on any number of threads. Timers of one
  fixed length (a batch's lease, a parked worker's wait) sit in first-in, first-out lanes beside
  the heap, and leave in the order the heap alone would give.

### Determinism

- Every random draw comes from a seeded xoshiro128** generator, with one independent stream per
  purpose (`churn`, `storage`, `network`, `corruption`), each seeded from the run seed and the
  purpose's name. Adding draws for one purpose never shifts another's sequence. A purpose can
  also have one stream per simulated process, seeded from the process's index as well
  ([ADR-0008](0008-crawl-at-full-scale.md#the-windowed-engine)), so a process draws the same
  numbers whichever thread runs it.
- The same configuration and seed give the same results, which `test/sim/fleet_test.ts` checks.

### Node state

Each node is a slot in five typed arrays, 29 bytes in all, with no object per node:

| Field | Array | Meaning |
| --- | --- | --- |
| `online` | `Uint8Array` | 1 while online, 0 while offline |
| `capacity` | `Float64Array` | bytes the node offers |
| `used` | `Float64Array` | bytes it holds |
| `nextTransition` | `Float64Array` | when it next goes offline or comes back |
| `generation` | `Uint32Array` | increments when the node returns empty, so a holder record made before no longer matches |

With the event queue's slot per node, the state measured 50 bytes a node. Later components (the
chunk store's index, the frontier) add arrays of their own.

### Churn and returning nodes

- Each node alternates online and offline periods. Online periods are exponential; offline periods
  follow `offlineDistribution`, lognormal by default or exponential as a preset, with mean
  `offlineDuration`. The mean online period, `offlineDuration × (1 - f) / f`, makes the long-run
  offline share equal `offlineFraction` (f) for either distribution.
- A node returns empty with probability `returnEmptyShare`: its `used` resets to 0 and its
  `generation` increments. Otherwise it returns with everything it held.
- A run starts each node offline with probability f, partway through a length-biased offline
  period, so the fleet starts in its long-run state. Measurements of the offline share still skip
  a two-day warm-up.
- Changed 2026-12-07 by [ADR-0004](0004-full-scale-by-proxy.md#read-availability)'s spike: the
  first build drew each starting offline period fresh, so starting nodes came back too soon: with
  lognormal downtime the offline share fell to about 0.073 within six virtual hours and took four
  to six days to return to 0.1, longer than the warm-up. The measurements in this ADR come from that first build; ADR-0004 records the rerun.
- The measured offline share came out at 0.0995 (lognormal) and 0.1001 (exponential), against the
  target 0.1: the churn model agrees with the closed-form figure the design doc's estimates rest on.

### Storage spread

Node capacities are lognormal with spread `nodeStorageSpread`, scaled so that they sum exactly to
`fleetStorage`. At the default spread, 763 of 100,000 nodes (seed 1) offer less than 100 MB, the
plan's largest file, so the store cannot assume a node holds a whole file.

### Network and messages

- A message from one node to another arrives after a lognormal delay (median 50 ms, spread 0.5),
  and never sooner than 5 ms. The floor dates from 2026-12-07
  ([ADR-0008](0008-crawl-at-full-scale.md#what-changes-in-the-simulation-model)): it gives threads
  that each simulate a part of the system a span in which nothing sent can arrive. It touches
  about 2 draws in a million, the lognormal's tail 4.6 standard deviations below its median (a
  closed form).
- It reaches the receiver only if the receiver is online when it arrives; a node that is offline
  cannot send. A lost message is the protocol's to notice, by timeout or retry.
- There is no bandwidth or connection limit, as the plan sets.
- The first protocol that sends messages implements this model on the same event queue; the spike
  measured churn only.

### Corruption

Each read returns damaged bytes with probability `corruptionRate`, drawn from the `corruption`
stream; a damaged copy fails its hash check, which the read path and the repair loop handle.

### Defaults

The run variables this ADR sets, and why. No trace of real consumer devices backs any of them, so
each one is **unvalidated**; a run can override every one:

| Variable | Default | Why |
| --- | --- | --- |
| `offlineDuration` | 4 hours (mean) | overnight sleeps and short drop-offs mixed; the repair loop's grace period, which the redundancy ADR decides, gets set against it |
| `offlineDistribution` | `lognormal` | many short absences and a few long ones; `exponential` is the preset that matches closed form |
| `offlineSpread` | 1.5 (lognormal spread of offline periods) | a long tail at a fixed mean; the median is 4 × exp(-1.125) hours, about 1.3 hours |
| `returnEmptyShare` | 0.001 | about 1,800 empty returns per 30 days at the target scale (measured: 1,828), so repair after real loss happens every day of a run |
| `nodeStorageSpread` | 2 (lognormal spread of capacities) | a wide spread from phones to home servers, with some nodes too small for a 100 MB file (measured: 763) |
| `corruptionRate` | 10^-6 per read | rare, but frequent enough that a full-scale run, with billions of reads, exercises the verify-and-replace path |
| message delay | lognormal, median 50 ms, spread 0.5, at least 5 ms | home connections over the internet; bandwidth stays unlimited by the plan |

## Options considered

- **Discrete-event time** (chosen): deterministic, and idle time is free; the spike measured about
  4.7 to 5.4 million events a second on one core, so a billion events take roughly 3.5 minutes.
- **Real time, scaled down:** not taken; timers jitter, so runs do not repeat, and idle time costs
  wall time.
- **An existing simulation library:** not taken; the loop and heap take about a hundred lines, and
  a library would have to pass the toolchain rule's fit test (Deno, a virtual clock, determinism)
  for no gain at this size.
- **One object per node:** not taken; objects cost tens of bytes of header each and load the
  garbage collector, where typed arrays hold 29 bytes a node off the managed heap.
- **`Math.random`:** not taken; it cannot take a seed. **PCG and other 64-bit generators:** not
  taken; 64-bit arithmetic in JavaScript needs BigInt, which is slow. **Smaller 32-bit generators
  (mulberry32):** not taken; xoshiro128** has better statistical quality at the same speed.
- **Exponential downtime only:** kept as a preset, not the default; it understates long absences,
  which drive the repair load and the chance that all of a chunk's holders stay down together.
- **A daily cycle:** not taken; correlated sleeping breaks the plan's premise of independent
  failures, and would need the plan changed first.
- **Returns always intact:** kept as `returnEmptyShare` = 0; as a default, the only loss would be
  corruption, and the durability goal would go untested. **Some nodes never return:** not taken;
  the premise says every node returns.

## Consequences

- Every later component holds its per-node or per-key state in typed arrays and schedules work on
  the one event queue.
- A run is reproducible from its configuration and seed, so anyone can replay a failing run exactly.
- Throughput sets the budget for full-fidelity work: about 3.5 minutes of one core per billion
  events, measured for churn events only. Message events cost more, so task D measures again when
  messages exist, and its full-fidelity slices size themselves from that.
- Holder records carry a node's generation, so a wiped node never counts as holding what it lost.
- Re-evaluate if a trace of real device availability turns up (refit the defaults), if correlated
  churn proves to matter (a new ADR, with the plan changed), or if message-heavy runs fall far below
  the measured rate.
