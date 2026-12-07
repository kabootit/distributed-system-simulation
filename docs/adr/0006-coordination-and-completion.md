---
type: ADR
id: "0006"
title: "Coordination: one small group for leases and the completion signal"
description: "One group of 5 nodes holds the few values that need agreement: each shard's lease as a fencing token, the completion watermark and the mirror's root hash. The crawl is complete when every shard's quiet interval, from one idle report to a later one with the same counters, covers a common instant. The simulation models the group; no consensus protocol runs."
status: active
date: 2026-12-07
---

# ADR-0006: Coordination: one small group for leases and the completion signal

**Status:** Active · **Date:** 2026-12-07

## References

- [Design doc, decisions at a glance](../design.md#decisions-at-a-glance): this ADR decides the
  "Coordination" row and the hard problem "Knowing when the crawl ends".
- [Project plan, candidate design direction](../plans/2026-11-30-project-plan.md#candidate-design-direction):
  the baseline (a small Raft group) and its alternative (none: gossip or a DHT).
- [ADR-0005](0005-frontier-and-seen-set.md): the shards whose leases the group grants, with the
  spike's table of runs. [ADR-0007](0007-crawler-rules.md): the crawler's rules.
- [Toolchain rule](../rules/toolchain.md#additional-tech-and-algorithms): a consensus library needs
  a spike, an ADR and a go-ahead.
- [Deliverable plan](../plans/2026-12-07-crawl-decisions.md) and
  [delivery note](../notes/2026-12-07-crawl-decisions.md).

## Context

Almost all of the crawl's state can be eventual or owned by one node at a time. A few values
cannot: two nodes must never both own a shard, and the fleet must say "the crawl is complete" once, and
only when true. The plan names the detection of that moment a hard problem: workers and shard
owners join and leave while it happens.

The user chose, in plan mode, to model the group in the simulation: a register that answers only
while a majority of its members is online. No consensus library, and no hand-written protocol.

The spike behind [ADR-0005](0005-frontier-and-seen-set.md#context) ran the crawl to its completion
signal in six scenarios, and found two faults in the design doc's first termination rule, "two
snapshots in a row show all shards idle and sent equal to received":

- **It could not complete under harsh churn.** A snapshot needed a report from every shard, so
  every shard needed an active owner at one moment. With 1,024 shards, each ownerless about 4% of
  the time under harsh churn, that moment did not come: the full-fleet run crawled every asset and
  then ran to its one-day limit with no signal.
- **Links sent and received do not balance under churn.** A worker that goes offline leaves links
  unsent, or in flight to a shard that has no owner, and nobody sends them again; the batch goes
  out again instead, and its second worker sends the links again. Without churn every link sent
  arrived; in the three harsh scenarios, 2,196 to 4,894 of about 10.3 million never did
  ([ADR-0005](0005-frontier-and-seen-set.md#context), "Links sent" and "Links received"), so a
  rule waiting for the two to match would wait forever.

## Decision

**One group of 5 nodes holds the values that need agreement: each shard's lease, as a fencing token
that only increases, the completion watermark, and the mirror's root hash. The group declares the
crawl complete when every shard's quiet interval covers one common instant. The simulation models
the group as a register that answers while a majority of its members is online.**

### Duties

- **Shard leases.** A shard whose owner has been offline past `shardLease` asks the group for a
  new owner. The group grants it to the first online candidate under a new fencing token, one
  higher than the last. A holder of the shard's log rejects a write carrying an older token, so an
  owner that returns late cannot act.
- **The completion watermark,** written once.
- **The root hash** of the finished mirror, which the manifest's ADR defines.
- Nothing else. Reads never touch the group, and a shard whose owner is online never does.

### The completion signal

- Every `snapshotInterval`, 10 seconds, the group polls each shard's owner, which reports how many
  URLs it has pending and leased, how many links it has ever received and how many URLs it has
  ever finished. Both counters only increase.
- A shard is **quiet** from one report to a later one when both are idle (nothing pending, nothing
  leased) and carry the same counters: nothing arrived and nothing finished in between, so it was
  idle the whole time, any spell without an owner included.
- The crawl is **complete** when every shard has a quiet interval and they share an instant: the
  latest start among them comes before the earliest end.
- Why that is safe: at that instant no shard has a batch leased. A worker sends links only while
  it holds a leased batch, and reports the batch done only after an acknowledgment for every link
  ([ADR-0005](0005-frontier-and-seen-set.md#batches-and-their-leases)), so no link is in flight. A
  link still arriving from a batch whose lease ran out names a URL the batch's second issue has
  delivered already.
- A shard without an owner delays the signal only until it has an owner and reports again. Under
  harsh churn on the full fleet the signal came at 370 virtual seconds, against 90 at default churn;
  a test checks over five seeds that it never comes while work remains.

### Size

- 5 members. By the design doc's [estimates](../design.md#estimates), a group of 3 lacks a majority
  2.8% of the time at 10% offline, 5 members 0.86%, 7 members 0.27%. While it lacks one, a shard
  that needs a new owner waits and the signal waits; everything else goes on.
- The spike's group refused 718 requests for want of a majority in the full fleet's harsh run and
  none in the others; it did not measure the no-majority share itself, which stays the estimate's.
- The spike never replaces a member. Members stay offline for hours at default churn, so the build
  needs membership change, or the group's availability decays as members leave.

### What the simulation models

- The group is a model: its members are five nodes drawn by hash, it answers a request only while
  three are online, each answer costs a message delay each way, and its tokens only increase. It
  stands for what a consensus protocol guarantees, one agreed sequence of grants, and runs none.
- The simulation's clocks are perfect, so an owner knows exactly when its lease ran out and a
  stale owner never acts. The fencing check exists and has a test, but no run exercises it. A real
  fleet's clocks drift, which is what the token is for.
- A deployment needs a real consensus implementation. Whether the full simulation needs one is a
  later decision, through the toolchain rule.

### Defaults

The run variables this ADR sets, each unvalidated against a real fleet:

| Variable | Default | Why |
| --- | --- | --- |
| `coordinationGroupSize` | 5 | under 1% of time without a majority, by the estimate |
| `snapshotInterval` | 10 s | the signal follows the end of work within three rounds, when every shard has an owner |

## Options considered

- **One small group** (chosen). **No coordination, gossip or a DHT only:** not taken; nothing would
  fence a returning owner, and completion would be a guess.
- **Quiet intervals per shard** (chosen). **Two idle snapshots in a row, each of every shard:** the
  design doc's first rule, built first and replaced; see [Context](#context). **Counting links sent
  and received:** dropped; see [Context](#context).
- **A model of the group** (chosen, the user's choice). **A consensus library in the simulation
  now:** not taken; the measurements here need the group's availability and delays, not its
  internals.
- **3 or 7 members:** not taken; 3 stalls owner changes almost 3% of the time, and 7 buys little
  over 5 for more consensus traffic.

## Consequences

- The crawl ends with one recorded signal, and a run can check it: at the signal, nothing is
  pending or leased and the crawl has finished every reachable asset.
- The group is the one part every owner change waits on. Its size trades those waits against
  consensus traffic, and its members need replacing when they stay away.
- The design doc's crawl diagram and consistency table change to the quiet-interval rule.
- Re-evaluate if a run shows the signal before the work ends, if owner changes wait on the
  group for a visible share of a crawl, or if the store's or the manifest's ADR needs the group to
  hold more.
