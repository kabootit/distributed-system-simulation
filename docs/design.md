# System design

What the distributed web archive does, the parts it has, and how they work together, from the crawl
of the seed page to a site redeployed from the fleet. Read it to understand the system before reading
the code, or to see which decisions are still open and what each one trades.

**The doc explains; the ADRs decide.** Most decisions below are still **open**: for those, the doc
describes the project plan's candidate design as the baseline, names the main alternative, and says
which ADR will decide it. Decided rows say so and link their ADR, and the doc changes with each ADR
that lands. The problem statement, target
scale and run variables live in the [project plan](plans/2026-11-30-project-plan.md#the-challenge);
this doc does not repeat them beyond what a reader needs here.

## Overview

The system crawls website.com once, stores a complete mirror across a fleet of about 100,000
unreliable consumer devices with no central storage, and serves any asset, or the whole mirror, as
verified bytes while about 10% of the devices are offline at any moment. Afterwards it can redeploy
the site from the fleet, so that every original URL answers as it did on the original site.

In the baseline design, every stored object is immutable and addressed by the SHA-256 hash of its
bytes. The crawl splits each file into chunks, places each chunk on nodes chosen by its hash, and
records each URL in a manifest that is itself stored and replicated the same way. A background
repair loop keeps enough copies of everything as nodes come and go, and a small coordination group
holds the few values that need agreement: leases, the completion signal and the mirror's root hash.

The scale the design must hold at, from the project plan:

| Quantity | Target |
| --- | --- |
| Assets | about 1 billion, from a few dozen bytes to 100 MB each |
| Corpus | under 100 TB |
| Nodes | about 100,000, heterogeneous in free space |
| Fleet storage | over 10 PB |
| Offline at any instant | about 10%, independently; every offline node returns |

The goals, in priority order:

1. **Consistency:** crawl every reachable in-domain asset once, dedup correctly, and give clients a
   verifiably complete mirror.
2. **Recoverability:** survive continuous churn with zero permanent data loss and no operator, and
   keep reads working while the fleet heals.
3. **Serve path:** any client gets verified bytes for any asset or the whole mirror, despite the 10%
   offline.

## Decisions at a glance

Each design decision, the baseline this doc describes, the main alternative, and what the choice
trades. Each open row names the work that decides it; a decided row says **decided** and links
its ADR. [Components](#components)
explains each part the table names, and the [Terms](README.md#terms) table defines the vocabulary
(ring, holder, fencing token, pack block). The two with the most leverage
on the measured results are the redundancy scheme (with its replication factor k) and the
consistency of the frontier.

| Decision | Baseline | Main alternative | What it trades | Decided by |
| --- | --- | --- | --- | --- |
| Object addressing | content-addressed, immutable: key = SHA-256 of the bytes | URL-keyed, mutable | free dedup, integrity by re-hashing, idempotent retries; against simpler lookup by URL | ADR |
| Chunking | fixed-size chunks under a per-file Merkle tree | content-defined chunking | simplicity and predictable placement; against dedup across similar files | ADR |
| Small objects | pack files below a threshold into larger blocks | one stored object per file | less per-object overhead; against finer dedup and repair | ADR (sets `smallObjectPackSize`) |
| Placement | consistent-hash ring, weighted by free space; a key's holders are its first k successors | a replicated placement table | nothing to store or agree on; against explicit control of where data goes | ADR |
| Redundancy | k-way replication, kept at k by a repair loop | erasure coding | simple reads and repair; against far less storage per unit of availability ([Estimates](#estimates)) | ADR (sets `replicationFactor`) |
| Crawl order | **decided:** breadth-first by the depth at which the crawl first found a URL, under rules that judge each link from its text and its response; a depth limit of 32 bounds pages that never end | depth-first, or a budget per URL pattern | the whole site's shallow pages early, traps met late and bounded; against a few hundred trap pages kept | [ADR-0007](adr/0007-crawler-rules.md), active |
| Frontier and seen-set | **decided:** 1,024 shards by hash of the canonical URL, one owner per shard under a fenced lease, batches leased to workers and issued again on expiry; at-least-once | a consensus group per shard, exactly-once | every asset crawled under any churn measured, and a shard without an owner for seconds, not hours; against duplicate fetches (none at default churn, 0.9 to 1.5% under harsh churn) | [ADR-0005](adr/0005-frontier-and-seen-set.md), active |
| Coordination | **decided:** one group of 5 for shard leases as fencing tokens, the completion watermark and the root hash; completion when every shard's quiet interval covers one instant | none: gossip or a DHT only | a clean completion signal; against a group that can lose its majority | [ADR-0006](adr/0006-coordination-and-completion.md), active |
| Ingress | the client asks any online node, which fetches and verifies for it | the client fetches chunks from holders directly | one simple entry point; against an extra hop | ADR |
| A returning node's data | **decided:** intact, except that a share `returnEmptyShare` (default 0.001) comes back empty | always intact; some never return | real loss to repair, so durability gets tested; against the premise taken literally | [ADR-0002](adr/0002-simulation-model.md), active |
| Simulation model | **decided:** one deterministic discrete-event loop in virtual microseconds, the fleet in typed arrays, renewal churn with lognormal downtime | real time, scaled | speed and determinism (measured: about 5 million churn events a second); against realism of timing | [ADR-0002](adr/0002-simulation-model.md), active |
| Corpus generator | **decided:** every asset a pure function of (seed, asset id) by a counter-based hash; a computed tree backbone with log-uniform cross-links; mess links in configured shares, each URL labeled | a stored, pre-generated graph | a billion assets with nothing stored, in any order (measured: about 5.2 million assets a second); against free-form structure | [ADR-0003](adr/0003-corpus-generator.md), active |
| Full scale by proxy | **decided:** full fidelity for each measurement whose cost fits the run's budget, otherwise a proxy validated against full fidelity; rare loss by importance sampling | slices for every measurement, or smaller runs extrapolated | fewer numbers resting on a proxy; against a cost model to keep current | [ADR-0004](adr/0004-full-scale-by-proxy.md), active |

## Components

The system's parts, each with its job, the state it owns, where that state lives, and how it fails
and recovers. Every component runs on fleet nodes; nothing runs anywhere else.

### Crawler workers

- **Job:** take a batch of URLs from a frontier shard, fetch each one from website.com, classify the
  response, extract and canonicalize every link (`<a href>`, `srcset`, CSS `url()`, `<link>`,
  `<base>`), store the content as chunks, write the URL's manifest record, send each in-scope
  link to the frontier shard that owns it, and report the batch done once it has an acknowledgment for every
  link ([ADR-0005](adr/0005-frontier-and-seen-set.md#batches-and-their-leases)). The rules
  for what to follow are [ADR-0007](adr/0007-crawler-rules.md)'s.
- **State:** only the batch in hand.
- **Where:** any online node; each serves one home shard.
- **Failure and recovery:** a worker that goes offline mid-batch loses nothing durable. Its lease on
  the batch expires, and the shard owner hands the batch out again. Repeating a fetch is harmless:
  the same bytes produce the same chunk keys and the same manifest record.

### Frontier and seen-set shards

- **Job:** for one range of canonical-URL hashes, remember every URL ever seen and its state
  (pending, leased, done, or skipped with its reason), drop duplicates, and hand pending URLs to
  workers in leased batches, shallowest first. Together the shards hold the crawl's recursion as
  data: every pending URL is a call not yet made.
- **State:** the shard's seen-set and pending queue, and two counters for termination detection:
  links received and URLs finished.
- **Where:** in memory on the shard's owner, the first online successor of the shard's key on the
  ring, which holds a lease from the coordination group. The owner appends every change to a shard
  log, stored and replicated like any other object, so a new owner can rebuild the shard.
- **Failure and recovery:** when the owner goes offline, its lease expires and the coordination group
  grants the shard to the next successor with a higher fencing token. The new owner replays the
  shard log; storage holders reject writes carrying the old token. Batches leased but not reported
  done go out again, so a few URLs get crawled twice, which the design tolerates. An owner back
  within its lease, 30 seconds, carries on
  ([ADR-0005](adr/0005-frontier-and-seen-set.md#shards-and-owners)).

### Coordination group

- **Job:** agree on the few values that cannot be eventual: shard leases and their fencing tokens,
  the crawl's completion watermark, and the mirror's root hash.
- **State:** those values, in a replicated log.
- **Where:** five nodes running a consensus protocol from an existing library (the
  [toolchain rule](rules/toolchain.md#additional-tech-and-algorithms) forbids a hand-written one).
  The simulation models the group and runs no protocol
  ([ADR-0006](adr/0006-coordination-and-completion.md#what-the-simulation-models)).
- **Failure and recovery:** the group works while a majority of its members is online; at the
  baseline's 10% offline, a 5-member group lacks a majority about 0.9% of the time (unvalidated;
  see [Estimates](#estimates)). Meanwhile no new leases go out, but existing ones keep working and reads
  never touch the group. Members offline beyond a grace period get replaced through the protocol's
  membership change.

### Chunk store

- **Job:** hold immutable objects (chunks, pack blocks, manifest pages, shard logs) by their SHA-256
  key, and return them on request.
- **State:** each node's objects and an index of the keys it holds.
- **Where:** every node, in the free space it offers. A key's holders are its first k successors on
  the consistent-hash ring, where each node owns ring positions in proportion to its free space, so a
  small node receives less.
- **Failure and recovery:** a node that goes offline makes its copies unavailable until it returns
  or the repair loop copies them elsewhere. A holder re-hashes an object before acknowledging a write
  and when it scrubs its disk, so it never serves bytes it knows are wrong.

### Manifest

- **Job:** map every canonical URL to what the original site answered: status, content type,
  redirect target, and for content, the file's Merkle root, size and chunk keys, or its place in a
  pack block. It also records every URL variant that canonicalizes to it.
- **State:** a billion records, too many for one node.
- **Where:** sharded by the hash of the canonical URL into manifest pages, which the chunk store
  holds like any other object. A Merkle tree over the pages gives the whole mirror one root hash,
  which the coordination group records when the crawl completes.
- **Failure and recovery:** the same as chunks: pages are immutable objects, replicated and repaired
  by the same loop. A manifest page changes only during the crawl; a change writes a new page with a
  new key.

### Repair loop

- **Job:** keep k good copies of every object the ring assigns, forever: notice a node offline for
  longer than a grace period, copy each object it held from a surviving holder to the next
  successor, trim surplus copies once a returning node's copies count again, and scrub stored objects
  for corruption.
- **State:** none of its own beyond each node's view of ring membership.
- **Where:** every node, for the key ranges next to its own.
- **Failure and recovery:** the loop is idempotent: running it twice, or on two nodes at once, makes
  the same copies. The grace period keeps the 10% that is always briefly offline from triggering
  constant repair; the redundancy ADR sets its length against how long nodes stay away, a 4-hour
  mean with a long tail ([ADR-0002](adr/0002-simulation-model.md#defaults)).

### Serve path

- **Job:** answer a client's request for one asset or the whole mirror with verified bytes.
- **State:** none.
- **Where:** any online node; the client may contact any one of them.
- **Failure and recovery:** the entry node skips a holder that is offline or returns bytes that fail
  their hash, tries the next holder, and reports the failed hash to the repair loop. The client can check every object
  against the mirror's root hash, so a faulty entry node cannot pass off wrong bytes.

### Redeploy

- **Job:** serve the original site from the fleet: answer each original URL, query string included,
  with the original status, content type, redirect and bytes, with links resolving inside the
  mirror.
- **State:** none beyond the manifest.
- **Where:** a front end on any online node, over the serve path.
- **Failure and recovery:** the same as the serve path. A check harness replays every URL the
  generator defines and compares the answers with the generator's ground truth.

## How it works

Each flow end to end, one diagram per flow.

### The crawl, from the seed to the completion signal

The crawl is recursive, each page's links leading to more pages, but not on a call stack: links go
back into the frontier as new work, so depth has no limit and any worker can take any URL.

```mermaid
sequenceDiagram
  participant C as Coordination group
  participant F as Frontier shard owner
  participant W as Crawler worker
  participant S as website.com generator
  participant H as Chunk holders
  participant M as Manifest holders
  participant O as Other shard owners
  C->>F: lease and fencing token for a URL-hash range
  loop until the completion watermark
    F->>W: leased batch of canonical URLs
    W->>S: fetch each URL
    S-->>W: status, headers and bytes
    W->>W: classify, extract links, canonicalize
    W->>H: put chunks by content hash, k copies
    W->>M: put the URL's manifest record
    W->>O: each followed link, to the owner of its shard
    O->>O: drop links already in the seen-set, queue the rest
    O-->>W: acknowledgment
    W->>F: batch done, once every link is acknowledged
    C->>F: poll, every 10 seconds
    F-->>C: pending, leased, links received, URLs finished
  end
  Note over C,O: done when every shard's quiet interval covers one instant
```

A shard is quiet from one idle report to a later one with the same counters. A worker reports a
batch done only after an acknowledgment for each of its links, so when every shard is quiet at one instant, no
link is in flight ([ADR-0006](adr/0006-coordination-and-completion.md#the-completion-signal)).

### A file becoming chunks on nodes

The store keys every object by the hash of its bytes, so it holds the same bytes at many URLs once.

```mermaid
flowchart TD
  A["Fetched response: status, headers, bytes"] --> B{"Smaller than the packing threshold?"}
  B -- "yes" --> C["Append to a pack block"]
  B -- "no" --> D["Split into fixed-size chunks"]
  C --> E["Key each block or chunk: SHA-256 of its bytes"]
  D --> E
  E --> J["Manifest record: status, headers, chunk keys and Merkle root, or block key and offset"]
  J --> F["Store each block, chunk and manifest page on the first k ring successors of its key"]
  F --> G["Each holder re-hashes, stores, acknowledges"]
```

Packing spares tiny files a whole object's overhead; dedup and repair then work in whole blocks.

### A client read, verified

The client trusts only hashes, so a faulty entry node cannot pass off wrong bytes.

```mermaid
sequenceDiagram
  participant Cl as Client
  participant E as Entry node
  participant M as Manifest holders
  participant H as Chunk holders
  participant R as Repair loop
  Cl->>E: request a URL
  E->>M: look up the canonical URL
  M-->>E: manifest record with chunk keys
  loop each chunk
    E->>H: get the chunk from an online holder
    H-->>E: bytes
    E->>E: re-hash against the key
    alt hash fails
      E->>R: report the bad copy
      E->>H: get it from the next holder
    end
  end
  E-->>Cl: status, headers, bytes, Merkle proof
  Cl->>Cl: check the proof against the mirror root
```

A request for the whole mirror recurses down the Merkle tree from the root: manifest pages, then
records, then each file's chunks, each checked against its parent's hash. The tree is only a few
levels deep, which bounds this recursion.

### Repair after a node leaves and returns

A short absence costs nothing; only a node gone past the grace period triggers copying.

```mermaid
sequenceDiagram
  participant X as Node X
  participant N as Ring neighbor, repair loop
  participant T as Next successor
  X--xN: heartbeats stop
  alt back within the grace period
    X->>N: heartbeats resume, nothing copied
  else gone past the grace period
    N->>N: list the keys X held, from the ring
    N->>T: copy each key now under k online copies
    T->>T: re-hash, store, acknowledge
    X->>N: back online, with its key index
    N->>X: keys the ring no longer assigns X
    X->>X: drop each once k other good copies exist
  end
  Note over N,T: scrubbing re-hashes stored objects and treats a mismatch as a missing copy
```

### Redeploying the site from the nodes

Every original URL answers as the original site did, from what the crawl captured.

```mermaid
sequenceDiagram
  participant B as Browser or check harness
  participant FE as Mirror front end
  participant M as Manifest holders
  participant H as Chunk holders
  B->>FE: GET the original path and query
  FE->>FE: canonicalize as the crawl did
  FE->>M: look up the record
  alt content
    M-->>FE: status, headers, content keys
    FE->>H: fetch and verify the content
    FE-->>B: original status, content type and bytes
  else redirect
    M-->>FE: redirect target
    FE-->>B: the original redirect, pointing inside the mirror
  else never found
    FE-->>B: the original 404
  end
```

The check harness requests every URL the generator defines and compares each answer with its ground
truth.

## Consistency model

What each piece of shared state guarantees, and why that is enough for the goals:

| State | Guarantee | Why it suffices |
| --- | --- | --- |
| Stored objects (chunks, pack blocks, manifest pages, shard logs) | immutable; a copy is correct exactly when its bytes hash to its key | nothing ever updates, so copies cannot disagree; every read checks the hash |
| Manifest records | written during the crawl, frozen at completion | the generator answers a URL the same way every time, so a duplicate crawl writes the same record |
| Mirror root hash | written once, through the coordination group | one agreed value commits the whole mirror, and clients check everything against it |
| Frontier and seen-set | one owner per shard at a time under a fenced lease; at-least-once crawling | completeness needs every URL crawled at least once, and a duplicate costs only a fetch |
| Leases and fencing tokens | linearizable, in the coordination group; tokens only increase | a stale owner's writes carry an old token and holders reject them |
| Completion watermark | linearizable; set once, when every shard's quiet interval covers one instant | clients and the redeploy start only on a complete mirror |
| Ring membership | eventually consistent, spread by gossip | every node derives placement from its view; a reader whose view lags tries further successors |

## Failure handling

How the design handles each kind of failure the plan names:

- **Churn (about 10% offline at any instant):** reads skip offline holders; the repair loop waits out
  a grace period before copying, so brief absences cost nothing; shard ownership moves under fenced
  leases; the coordination group survives while a majority is online. The replication factor or
  erasure code sets how many objects are briefly unreadable ([Estimates](#estimates)).
- **Corrupt or wrong bytes:** every read and every write acknowledgment re-hashes the bytes; a
  mismatch skips the copy for the next holder and reports it; the repair loop replaces it from a
  good copy; scrubbing finds corruption before a read does. The simulation injects it at
  `corruptionRate`.
- **Duplicate crawls:** fenced leases keep two owners from both acting on a shard; a batch re-issued
  after a lease expires repeats fetches whose writes are idempotent; the seen-set keeps a URL from
  entering the queue twice.
- **Crawler traps:** canonicalization folds case, trailing slashes, tracking and session parameters,
  and protocol-relative links into one URL; scope rules skip other domains and schemes, dynamic
  endpoints and redirects that leave the domain; a depth limit bounds generated pages that never
  end, which answer like real pages, so no rule can skip them. The generator's ground-truth labels
  measure whether these rules kept, skipped and missed the right URLs: every class passes, and
  about 700 trap pages stay in ([ADR-0007](adr/0007-crawler-rules.md)).

## Hard problems

The project plan's hard problems, each with the baseline answer and what decides it:

| Problem | Baseline answer | Decided by |
| --- | --- | --- |
| Files larger than a node | fixed-size chunks, each placed by its own key on nodes weighted by free space; a file record lists its chunks and a Merkle root, and a reader verifies each chunk and the root | ADRs on chunking and placement |
| The round trip | the crawl captures status, content type, redirect target and URL variants with the bytes; the front end canonicalizes a request and answers from the record | ADR on the manifest record |
| Small objects at scale | files below `smallObjectPackSize` go into pack blocks, which dedup and repair as whole blocks; the corpus puts 7.0% of files under 1 KB ([ADR-0003](adr/0003-corpus-generator.md#kinds-and-sizes)) | ADR on packing |
| The manifest as big data | manifest pages are ordinary stored objects, sharded by URL hash, under one Merkle root | ADR on the manifest |
| Corrupt or wrong bytes | hash on every read and write, scrubbing, replacement from a good copy | ADR on redundancy and repair |
| Crawl edge cases | canonicalization, scope rules, redirects back through the frontier, a depth limit, each scored against ground truth | [ADR-0007](adr/0007-crawler-rules.md) (decided) |
| Knowing when the crawl ends | each shard reports its counters; complete when every shard's quiet interval covers one instant, recorded by the coordination group; no signal came early in any run, harsh churn included | [ADR-0006](adr/0006-coordination-and-completion.md) (decided) |
| Simulation limits | full fidelity where a cost model says it fits a 16 GB, 10-minute run, a validated proxy elsewhere ([The simulation](#the-simulation)); the model measured at about 5 million events a second and 50 bytes a node, the corpus at about 5.2 million assets a second with nothing stored, a scan of every chunk's holders at about 54 million chunks a second, and the crawl of all 10^9 assets in 431 to 444 s and at most 14.1 GB, on 3 loop threads and 5 fetch threads | [ADR-0002](adr/0002-simulation-model.md), [ADR-0003](adr/0003-corpus-generator.md), [ADR-0004](adr/0004-full-scale-by-proxy.md) and [ADR-0008](adr/0008-crawl-at-full-scale.md) (decided) |

## Estimates

Closed-form numbers that argue for and against the baseline. All of them are **unvalidated**: they
assume independent failures at the plan's offline fraction, f = 0.1, and count per billion (N = 10^9)
chunks, objects or keys. They describe availability at one instant, not loss: a returning node
keeps its data except for a small share that comes back empty
([ADR-0002](adr/0002-simulation-model.md#churn-and-returning-nodes)), so an offline copy is usually
only unavailable, and permanent loss comes from corruption or an empty return, which the simulation
models. Run
`deno task estimates` to print the table; `test/analysis/estimates_test.ts` fails when this copy and
the task's output differ.

| Estimate | Formula | Value |
| --- | --- | --- |
| Chunks unreadable at one instant, per billion, 2 replicas (2x storage) | `N × f^2` | 10,000,000 |
| Chunks unreadable at one instant, per billion, 3 replicas (3x storage) | `N × f^3` | 1,000,000 |
| Chunks unreadable at one instant, per billion, 5 replicas (5x storage) | `N × f^5` | 10,000 |
| Chunks unreadable at one instant, per billion, 9 replicas (9x storage) | `N × f^9` | 1 |
| Chunks unreadable at one instant, per billion, 10 replicas (10x storage) | `N × f^10` | 0.1 |
| Objects unreadable at one instant, per billion, erasure 10+5 (1.5x storage) | `N × P(more than 5 of 15 shards offline)` | 2,250,000 |
| Objects unreadable at one instant, per billion, erasure 10+10 (2x storage) | `N × P(more than 10 of 20 shards offline)` | 709 |
| Objects unreadable at one instant, per billion, erasure 10+20 (3x storage) | `N × P(more than 20 of 30 shards offline)` | 5.80 × 10^-6 |
| Share of time a 3-node coordination group has no majority online | `P(more than 1 of 3 offline)` | 0.028 |
| Share of time a 5-node coordination group has no majority online | `P(more than 2 of 5 offline)` | 0.00856 |
| Share of time a 7-node coordination group has no majority online | `P(more than 3 of 7 offline)` | 0.00273 |
| Smallest replication factor with under 1 unreadable chunk per billion | `min k: N × f^k < 1` | 10 |
| Storage headroom: fleet storage over corpus size | `10 PB / 100 TB` | 100x |
| Largest replication factor the fleet's storage could hold | `floor(10 PB / 100 TB)` | 100 |
| Average storage per node | `10 PB / 100,000` | 100 GB |
| Average corpus share per node, per replica | `100 TB / 100,000` | 1 GB |
| Chance of any collision among a billion 64-bit hashes | `1 - exp(-N(N-1) / 2^65)` | 0.0267 |
| Chance of any collision among a billion 128-bit hashes | `1 - exp(-N(N-1) / 2^129)` | 1.47 × 10^-21 |
| Chance of any collision among a billion 256-bit hashes | `1 - exp(-N(N-1) / 2^257)` | 4.32 × 10^-60 |

What the numbers argue:

- **Storage does not limit redundancy; availability does.** The fleet holds 100 times the corpus, so
  even 10 replicas use a tenth of it. At 3 replicas, about a million chunks per billion are
  unreadable at any instant; it takes 10 replicas to get below one. The replication factor is a
  choice about availability, repair work and per-object overhead, not about space.
- **Erasure coding beats replication at equal storage by orders of magnitude.** A 10+10 code, at 2x
  storage, leaves about 700 objects per billion unreadable, against a million for 3 replicas at 3x. The
  cost: a read gathers 10 shards from 10 nodes, and rebuilding one lost shard reads 10. A 10+5 code,
  at 1.5x, is worse than 3 replicas: too little parity for 10% offline.
- **The coordination group needs more than 3 members.** A 3-member group lacks a majority almost 3%
  of the time; 5 members bring it under 1%, and 7 under 0.3%. Leases stall while it is down, so its
  size trades write stalls against consensus traffic.
- **Content addresses need wide hashes.** A billion 64-bit hashes collide with almost 3% probability,
  so content keys use SHA-256. Identifiers inside the simulation can stay 64-bit when they are unique
  by construction, such as an asset's index, rather than by hashing.
- **A node is small next to a file.** The average node offers 100 GB, and holds about 1 GB of corpus
  per replica, but the spread is wide and some nodes cannot hold a 100 MB file, which is why files
  split into chunks.

## The simulation

The whole system runs in one Deno process on one machine: the fleet, the corpus, the network and the
clients. The [project plan](plans/2026-11-30-project-plan.md#simulating-the-target-scale-by-proxy)
sets out how it reaches full scale; in short:

- **The fleet** is 100,000 simulated nodes in typed arrays (one array per field, 29 bytes a node, no
  object per node). Each node alternates online and offline periods, offline ones lognormal by
  default, and a small share of returns comes back empty
  ([ADR-0002](adr/0002-simulation-model.md)). Measured at full scale: about 5 million churn events
  a second, and an offline share within 0.0005 of the target.
- **The corpus** is a pure function of (seed, asset id): kinds, sizes, content, links, mess and
  ground-truth labels come out of a counter-based hash on demand, and the link tree comes from id
  arithmetic, so the corpus stores nothing ([ADR-0003](adr/0003-corpus-generator.md)). A 10-million-id
  sample meets every target: about 86 TB in all, 40 B to 100 MB per file, each share within 5
  standard errors. Page bytes arrive with the crawler.
- **The network** is a model inside the process: a message from one node to another arrives after a
  lognormal delay (median 50 ms, at least 5 ms), or never, if the receiver is offline. Bandwidth
  is not a variable ([ADR-0002](adr/0002-simulation-model.md#network-and-messages)).
- **Time** is virtual: a discrete-event loop jumps from one event to the next, so idle periods cost
  nothing. The crawl runs several such loops, one per thread and each over some of the frontier's
  shards, in step through windows of 5 ms of virtual time, and the same seed gives the same crawl
  on any number of threads ([ADR-0008](adr/0008-crawl-at-full-scale.md#the-windowed-engine)).
- **Full scale by proxy:** virtual bytes, implicit state, compact state, discrete-event time,
  full-fidelity slices and rare-event estimation keep the cost down while the numbers hold at the
  target scale. A cost model gives each measurement's full-fidelity cost at full scale; a run takes
  full fidelity wherever it fits the budget, and a proxy validated against full fidelity elsewhere
  ([ADR-0004](adr/0004-full-scale-by-proxy.md)). A number whose validation has not passed says
  "unvalidated at full scale". Measured so far: unreadable chunks counted by scanning all 10^9
  chunks, by sampling and by exact analysis agree within 5 standard errors; permanent loss, too rare
  to observe at the target rates, comes from importance sampling, which agrees with direct
  simulation at raised rates.
- **The crawl at full scale** carries each link as the numbers the corpus draws, not as URL
  text, and holds every URL as a compact key. A hash of the key picks 1% of URLs to fetch by text
  as well, through the crawler's rules and the simulated server, and the two must agree exactly.
  Four runs crawled all 990,000,000 reachable assets of the 10^9 in 431 to 444 s and 13.3 to
  14.1 GB, inside the hard limits of 10 minutes and 16 GB, with no disagreement on 14.3 million
  sampled URLs ([ADR-0008](adr/0008-crawl-at-full-scale.md#the-runs-at-109-assets)).
- **A run's configuration** comes from one schema of the run variables: the defaults, then a
  preset, a config file and `--set` overrides
  ([ADR-0009](adr/0009-run-configuration-and-reports.md)). A value out of range or a variable
  the schema does not know fails before the run starts.
- **Every run** writes its resolved configuration, results and report under `runs/`, with a
  closed-form estimate beside each simulated value that has one. Each number names the technique
  that produced it and the validation behind it, and `deno task compare` sets runs side by side.
