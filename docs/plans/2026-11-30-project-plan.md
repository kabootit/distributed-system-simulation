# Plan: simulate a distributed web archive on one machine

> **Status:** approved 2026-11-30. Deliverable 1, the project setup, delivered on 2026-11-30
> ([delivery note](../notes/2026-11-30-project-setup.md)); Deliverable 2, the design doc, comes next.
> Edited in place until pushed, per [working-together.md](../rules/working-together.md).

## Context

- **System:** a distributed web archive. A one-time crawl of a static site stores a complete,
  retrievable mirror across a fleet of unreliable nodes, with no central storage.
- **Deliverable:** a local simulation of that system that runs on one Apple M1 Max.
- **Working model:** the project setup comes from the current LLM project template: its process
  for an LLM working with a human in the loop, its rules and
  constraints for the LLM, its preferred tech stack, and its docs discipline. Details under
  [Working model and tech stack](#working-model-and-tech-stack).
- **Open source:** the repository `kabootit/distributed-system-simulation` on GitHub, MIT.
- **Runs:** every core variable (the offline fraction and the rest) adjusts per run, every run writes
  a report, and runs with different variables compare side by side. See
  [Run variables, reports, and comparison](#run-variables-reports-and-comparison).
- **Design doc:** `docs/design.md` explains the system, its components, and how it works
  (Deliverable 2).

### Decisions made (2026-11-30)

- The local folder takes the name `distributed-system-simulation` before setup starts, so no path
  carries the earlier misspelling (`distrubuted`).
- MIT license, copyright "distributed-system-simulation contributors".
- Claude creates the GitHub repo with `gh repo create` and pushes, each step only after an explicit
  yes.
- Each deliverable gets its own branch, named `NNN-<slug>` in delivery order (`001-project-setup`,
  `002-design-doc`), kept on the remote and never rewritten once pushed, so outside write-ups can
  link each step ([git.md](../rules/git.md)).

## Deliverables

Each deliverable lands on its own branch, named in delivery order:

1. **Project setup** (branch `001-project-setup`, below): the template's LLM setup and folder
   organization, ready to publish, with no simulation code yet.
2. **The system design doc** (branch `002-design-doc`), `docs/design.md`, linked from
   `docs/README.md`, written before any simulation code (see [Order of work](#order-of-work)).
3. **The simulation itself**, built step by step after the design doc, until it meets
   [What done looks like](#what-done-looks-like); each step's plan names its branch, continuing
   from `003`.

## Deliverable 1: project setup

Set up the project with the template's LLM setup and folder organization, ready to publish. No
simulation code yet.

### What gets created

Files carried over from the template and rewritten for this project, with anything specific to the
template's own subject removed:

| Path | Contents |
| --- | --- |
| `README.md` | what the project is, status, quick start (`deno task doctor`, `deno task lint`), link to docs/ |
| `LICENSE.md` | MIT |
| `CLAUDE.md` | Always list, Read-before table, skills, tasks, layout, all for this project |
| `AGENTS.md` | pointer to CLAUDE.md and docs/ for other agents |
| `TODO.md` | every task this plan lists, as checkboxes, ticked (`[x]`) when done rather than deleted |
| `.gitignore` | `.DS_Store`, `/build/`, simulation run output |
| `.markdownlint.jsonc` | as the template |
| `deno.json` | tasks `check`, `test`, `lint`, `lint:docs`, `lint:security`, `doctor`; strict TypeScript; fmt at 100 columns; lint rules `no-explicit-any`, `explicit-function-return-type`, `explicit-module-boundary-types`; frozen lock |
| `.claude/settings.json` | deny list (brew install and upgrade, npm, npx, pip, python, curl, wget) and ask list (git add, commit, push, remote changes, `gh repo create`) |
| `.claude/skills/docs-review/` | SKILL.md and references/page-types.md |
| `.claude/skills/security-audit/` | SKILL.md, rewritten for a simulation: scoped permissions, no network in simulation tasks, writes only to the run-output folder, imports and lockfile, attribution, home paths |
| `docs/README.md` | the docs index and a Terms table (node, chunk, shard, scale proxy, and so on, as they arrive) |
| `docs/requirements.md` | Deno 2.9.8 or later, macOS on Apple Silicon (tested); what `doctor` checks |
| `docs/architecture.md` | code organization only for now; diagrams arrive with the simulation |
| `docs/rules/` | the eleven rules (declarative style, docs, git, minimal surface, return types, security first, tests, toolchain, verify derived values, working together, writing style), adapted; toolchain gains the "additional tech" process from this plan |
| `docs/adr/` | README.md index, 0000-template.md, and ADR-0001 project conventions (the template, enforced rules, MIT, open source) |
| `docs/plans/2026-11-30-project-plan.md` | this plan, in the template's plan format |
| `docs/manual-tests/README.md` | how a manual test runs; no tests yet |
| `docs/notes/2026-11-30-project-setup.md` | the delivery note for this deliverable |

Code (Deno, `src/` by concern, `test/` mirroring it):

| Path | Contents |
| --- | --- |
| `src/shared/task.ts`, `deno_version.ts`, `repo_files.ts` | the task runner with the Deno version check, and the repo file walker |
| `src/lint/docs.ts` | the template's mechanical docs rules: ADR format and registration, plan and note naming, reachability, dead links and anchors, fence languages, em dashes, passive voice, personal information |
| `src/lint/security.ts` | the generic security invariants: scoped permissions per task, the import allowlist, the Claude Code deny and ask lists, no AI attribution lines, no home paths, tests only in `test/`; the template's checks specific to its own subject dropped |
| `src/setup/doctor.ts` | checks the requirements in docs/requirements.md (Deno version, platform) |
| `src/tasks/` | `doctor.ts`, `lint_docs.ts`, `lint_security.ts`, each `await runTask(main)` |
| `test/` | `structure_test.ts` (no loose files, only tasks exit, tests mirror sources), plus a test per module, with a failing probe for every lint rule |

Left out for now, by the [minimal-surface rule](../rules/minimal-surface.md): `src/model/schemas.ts`
and the Zod import arrive with the first data shape (asking before the install), `CHANGELOG.md` with
the first release, and `docs/learnings/` with the first learning.

### Order of work for Deliverable 1

0. Handover (done on 2026-11-30): copy the project's Claude memory note to the renamed folder's memory
   location, rename the folder, and open it in a new VS Code window for a new session.
1. Confirm the folder path and read the plan.
2. Read the template's source for each carried-over file, then write the adapted version through
   the Edit and Write tools.
3. Run `deno task lint` until it passes, and `deno task doctor`.
4. Run the docs-review and security-audit skills, and fix what they find.
5. Write the delivery note.
6. Stop and report what to check by hand.
7. On request: `git init`, create the branch `001-project-setup`, show the first commit message (no
   AI attribution), and commit there. After review, point `main` at the same commit.
8. On an explicit yes: `gh repo create kabootit/distributed-system-simulation --public` and add the
   remote. On a further explicit yes: push `001-project-setup` and `main`, and keep
   `001-project-setup` on the remote.

## The challenge

The problem the simulation answers, stated so that it stands alone.

### Premise

- Mirror a large static website, website.com, across a fleet of unreliable nodes. No central storage.
- website.com is fictional: a generator produces it synthetically, and nothing fetches it from the
  network.
- Its pages carry many external links; the mirror keeps only website.com content.
- The nodes are flaky consumer devices that sleep, drop off, and reconnect.
- Everything (system logic, fleet, corpus) runs on one Apple M1 Max.

### The system to simulate

A one-time crawl of a static site, stored durably across the fleet, then served to clients on
demand. Two phases:

1. **Crawl:** starting from the seed page, follow only website.com links, fetch every reachable static
   asset once, and store it across the fleet.
2. **Serve:** after the crawl, any client can retrieve any asset, or the complete set, on demand.
   Content never changes, and nothing refreshes it.

### Target scale

The numbers the simulation must stand for:

| Quantity | Target |
| --- | --- |
| Assets | about 1 billion |
| File size range | a few dozen bytes to 100 MB per file |
| Total corpus size | under 100 TB |
| Fleet storage available | over 10 PB (over 100x the corpus) |
| Nodes | about 100,000 |
| Offline at any instant | about 10% |

No run on one M1 Max reaches these numbers directly. The simulation must still produce results that
hold at these numbers, by proxy: see
[Simulating the target scale by proxy](#simulating-the-target-scale-by-proxy).

### Fleet

The compute and storage substrate:

- About 100,000 nodes, heterogeneous in storage. Free space per node varies widely, and some nodes
  cannot hold a large file whole.
- About 10% offline at any instant; every offline node eventually returns; failures are independent.
- Each node contributes all its resources while online, with no external contention.
- Reachability: the offline share (about 10%) is the only thing that makes a node unreachable.
  Clients and other nodes can reach every online node directly.
- No bandwidth or connection limits. Bandwidth is not a variable in this simulation.
- The fleet is the only storage and compute. No central server, no cloud, no outside storage.
- Aggregate storage over 10 PB.

### Corpus

The site to mirror:

- About 1 billion static assets (pages, images, video, audio, documents) in the website.com domain.
- File sizes from a few dozen bytes to 100 MB; total under 100 TB, against over 10 PB of fleet
  storage, so over 100x storage headroom.
- Pages carry many external links (other domains). The crawl follows only website.com links and
  never follows or stores an external link's target.
- The corpus is messy, like a real large site, not an ideal graph. Besides the assets to mirror, it
  holds:
  - links the crawl must not follow: external domains, other subdomains, `mailto:`, `tel:`,
    `javascript:` and `data:` links, fragment-only anchors, and redirects that leave the domain;
  - URLs out of scope: dynamic endpoints (search results, forms, login and account pages, API
    calls), and generated pages that never end (calendars, paginated filters with endless
    combinations);
  - broken and odd responses: 404s, soft 404s (an error page with status 200), server errors,
    redirect chains and loops, and content types that do not match the file extension;
  - noisy URLs: tracking and session parameters, case and trailing-slash variants, relative and
    protocol-relative links, and the same content at many URLs;
  - links hidden in places beyond `<a href>`: `srcset`, CSS `url()`, `<link>` and `<base>` tags;
  - orphan assets that nothing links to, which a crawl cannot reach and completeness must not count.
- The generator labels every URL with its ground-truth class, so the report can check what the crawl
  kept, skipped, and should have kept.
- No rate limiting and no stealth. The only hard problems are distribution, consistency, and
  recovery.

### Design goals, in priority order

1. **Consistency:** crawl every reachable in-domain asset once (completeness), dedup correctly across
   nodes, and give clients a verifiably complete mirror.
2. **Recoverability:** survive continuous node churn with zero permanent data loss and no operator
   intervention; reads keep working while the fleet heals.
3. **Serve path:** a client connects, requests an asset or the whole mirror, and receives verified
   bytes, even though about 10% of nodes are offline at any time.

### Hard problems the design must answer

Beyond the goals above, each of these needs an explicit answer, in an ADR or in the design:

- **Files larger than a node.** A single node may not hold an entire file, so no design may assume
  one node holds one whole asset. The design splits files into pieces placed across nodes, and states
  how it splits a file, where the pieces go given each node's free space, and how a reader reassembles
  and verifies the whole file.
- **The round trip.** Going from a website, to the best storage layout across unreliable nodes, and
  back to a working website deployed from those nodes. The redeployed site must behave like the
  original: the same URL paths and query strings, content types, redirects, and links that resolve
  inside the mirror. The design states what the crawl captures (bytes plus the metadata needed to
  serve them again) and how a request for the original URL becomes the right bytes with the right
  headers.
- **Small objects at scale.** Many of the billion assets are tiny, so per-object overhead (metadata,
  hashing, replication messages) can cost more than the bytes. Decide whether to pack small objects
  into larger blocks, and what that does to dedup and repair.
- **The manifest is itself big data.** A billion URL-to-content entries cannot live on one node; the
  system must distribute, replicate, and repair the manifest like the content.
- **Corrupt or wrong bytes.** A node can return damaged data (disk errors, partial writes). Every
  read checks the bytes against their hash, and the system replaces a bad copy from a good one.
- **Crawl edge cases.** URL canonicalization, the same content at many URLs, redirect chains, and
  link structures that never end (generated pages) must not break completeness or termination.
- **Knowing when the crawl ends.** The system must detect termination while workers and frontier
  owners join and leave.
- **Simulation limits.** 100,000 actors and a billion virtual assets must fit in one machine's memory
  and finish in a reasonable time, while still showing full-scale behavior (next section).

### Simulating the target scale by proxy

The simulation runs at the full nominal scale: 100,000 nodes, 1 billion assets, 100 TB of corpus,
10 PB of fleet storage. It does not shrink the problem and assume behavior carries over, because many
behaviors appear only at full scale. What shrinks is the cost of representing that scale.

Behaviors that appear only at full scale, which the results must show:

- **Load imbalance:** the busiest node or shard out of 100,000 (a maximum over many) grows with count.
- **Tails:** p99.9 and worst-case latencies, and the longest repair queues, which small runs never
  sample.
- **Hash collisions:** with 1 billion keys, 64-bit hashes collide with about 3% probability.
- **Fan-in:** 100,000 nodes talking to any shared coordination point.
- **Aggregate volume:** total repair work, manifest size, seen-set size, and message counts.
- **Rare events:** with billions of chunks, events with a tiny per-chunk probability (all k holders
  offline at once) do happen.

Techniques that cut cost without cutting scale:

1. **Virtual bytes.** Sizes and hashes are numbers, so byte totals stay exact at 100 TB and 10 PB
   with nothing stored. Real bytes exist only for sampled assets, in memory.
2. **Implicit state.** The simulation computes anything derivable on demand (an asset from its id, a
   chunk's placement and holders) and stores only deviations from it (repaired, moved or corrupt
   copies), sparsely.
3. **Compact state.** Typed arrays (struct of arrays) for the 100,000 nodes and for per-asset state,
   with no object per asset.
4. **Discrete-event time.** Virtual time skips idle periods, and work where per-item timing does not
   matter runs as batched events with exact counts.
5. **Full-fidelity slices.** Where per-message detail for all 1 billion assets costs too much, a
   random set of nodes or shards, always including the busiest, runs message by message under its
   true full-scale load, and the rest runs as aggregate load.
6. **Rare-event estimation.** Probabilities too small to observe (permanent data loss) come from exact
   analysis plus importance sampling, never from "zero observed".

Validation (the proxy proves itself):

- Each technique runs side by side with a full-fidelity simulation at the largest scale where both
  fit, and the two must agree within a stated tolerance.
- A full-fidelity run at full scale, where the machine allows it, is the final check (opt-in, long).
- Closed-form estimates sit beside simulated values; a disagreement is a finding, not noise.
- A number with no passing validation carries the label "unvalidated at full scale".

Corpus and resource cost:

- **Full-scale corpus definition.** The generator defines all 1 billion assets as a pure function of
  (seed, asset id), so the full corpus exists without storage. Exact computation or uniform sampling
  across the full 1 billion id space checks its full-scale statistics (size range a few dozen bytes
  to 100 MB, total under 100 TB, size distribution, duplicate fraction, link structure, and the share
  of each kind of mess listed under [Corpus](#corpus)), independent of how much of it a run crawls.
  Cost (estimates, unvalidated until the first build step measures them): generating one asset takes
  a few integer hash operations, on demand. The default statistics check samples about 10 million
  ids (seconds); an optional exact pass streams all 1 billion ids once (roughly 1 to 3 minutes on one
  core, under a minute across cores). Memory stays at tens of MB because nothing persists; nothing
  goes to disk, since the generator produces sampled real bytes in memory on demand.
- **Resource budget** (estimates, unvalidated until measured). Default runs use full-fidelity slices,
  stay under about 16 GB of the 64 GB of RAM, and finish in minutes. A full-fidelity full-scale run is
  opt-in, prints its expected time and memory before it starts, and writes only a small report to
  disk. The first build step measures events per second and bytes per asset and revises these
  limits.
- Each reported number states its technique, its validation, and whether that validation passed.

### Run variables, reports, and comparison

Run variables. Defaults come from the target scale; "ADR" means the ADR that decides the model sets
the default:

| Group | Variable | Default |
| --- | --- | --- |
| Fleet | `nodeCount` | 100,000 |
| Fleet | `offlineFraction` | 0.10 |
| Fleet | `offlineDuration` (how long a node stays offline before it returns) | 4 hours, mean (ADR-0002) |
| Fleet | `offlineDistribution` (the shape of offline periods: `lognormal` or `exponential`) | `lognormal` (ADR-0002) |
| Fleet | `offlineSpread` (the lognormal spread of offline periods) | 1.5 (ADR-0002) |
| Fleet | `returnEmptyShare` (share of returns that come back with no data) | 0.001 (ADR-0002) |
| Fleet | `fleetStorage` (total) | 10 PB |
| Fleet | `nodeStorageSpread` (free space per node, including nodes too small for a 100 MB file) | lognormal, spread 2 (ADR-0002) |
| Fleet | `corruptionRate` (share of reads that return damaged bytes) | 10^-6 (ADR-0002) |
| Corpus | `assetCount` | 1,000,000,000 |
| Corpus | `fileSizeMin` | 40 bytes |
| Corpus | `fileSizeMax` | 100 MB |
| Corpus | `corpusSizeMax` (total) | 100 TB |
| Corpus | `fileSizeDistribution` | five kinds (page, image, document, audio, video), each a share and a lognormal size (ADR-0003) |
| Corpus | `duplicateContentShare` (same bytes at many URLs) | 0.15 of non-page assets (ADR-0003) |
| Corpus | `externalLinkShare` (links to other domains and non-web schemes) | 0.30 of out-links (ADR-0003) |
| Corpus | `outOfScopeShare` (dynamic endpoints, never-ending generated pages) | 0.05 of out-links (ADR-0003) |
| Corpus | `brokenResponseShare` (404s, soft 404s, server errors, redirect loops) | 0.03 of out-links (ADR-0003) |
| Corpus | `noisyUrlShare` (tracking parameters, case and slash variants) | 0.10 of out-links (ADR-0003) |
| Corpus | `orphanShare` (assets nothing links to) | 0.01 (ADR-0003) |
| Corpus | `typeMismatchShare` (content type not matching the extension) | 0.001 (ADR-0003) |
| Corpus | `pageFanout` (child pages per page in the backbone) | 20 (ADR-0003) |
| Corpus | `crossLinksPerPage` (links to targets anywhere in the site) | 20 (ADR-0003) |
| Design | `replicationFactor` (k) | ADR |
| Design | `chunkSize` | ADR |
| Design | `smallObjectPackSize` (packing threshold for tiny files) | ADR |
| Design | `frontierShards` (shards of the frontier and seen-set) | 1,024 (ADR-0005) |
| Design | `crawlBatchSize` (URLs a shard leases to a worker at once) | 64 (ADR-0005) |
| Design | `batchLease` (time a worker has to finish a batch) | 60 seconds (ADR-0005) |
| Design | `shardLease` (time an owner may be offline before its shard moves) | 30 seconds (ADR-0005) |
| Design | `coordinationGroupSize` (members of the coordination group) | 5 (ADR-0006) |
| Design | `snapshotInterval` (time between the group's polls for the completion signal) | 10 seconds (ADR-0006) |
| Design | `crawlDepthLimit` (deepest link depth the crawl follows) | 32 (ADR-0007) |
| Design | `crawlDisallow` (path prefixes the crawl must not fetch) | `/login`, `/account/`, `/api/` (ADR-0007) |
| Run | `seed` | 1 |
| Run | `serveDuration` (virtual time to serve and repair after the crawl) | ADR |
| Run | `fidelity` (`auto`: full fidelity where the cost model says it fits the budget, a validated proxy elsewhere; `slice`; or `full`) | `auto` (ADR-0004) |
| Run | `sliceShare` (share of nodes and shards run message by message) | 0.01 (ADR-0004) |

- One Zod schema defines the run configuration: names, units, defaults, and allowed ranges. A value
  out of range fails before the run starts, with the variable named. Built
  ([ADR-0009](../adr/0009-run-configuration-and-reports.md)) for every variable above that built
  code reads; the variables of parts not built yet (`replicationFactor`, `chunkSize`,
  `smallObjectPackSize`, `serveDuration`, `corruptionRate`, `fidelity`) join with their ADRs.
  Sweeps and comparison charts are still to come.
- Ways to set them: a JSON config file, named presets (for example `target`, `quick`,
  `harsh-churn`), and command-line overrides (`--set offlineFraction=0.2`). A sweep runs one or more
  variables over a list of values, one run per combination.
- The same configuration and seed always produce the same results.

Report after every run:

- Each run writes a folder under `runs/` (ignored by git), named by time and run name, holding:
  - `config.json`: the fully resolved configuration, every default filled in;
  - `results.json`: every metric, in a shape a Zod schema defines;
  - `report.md`: the human-readable report.
- The report covers the configuration (highlighting what differs from defaults), the task C metrics
  (completeness, dedup correctness, durability, recovery time, read availability, read tail
  latency), each metric against the design goals as pass or fail, the technique and validation
  behind each number, and the run's own cost (wall time, peak memory, events processed).

Comparing runs:

- `deno task compare <run> <run> ...` produces a comparison report: the variables that differ
  between the runs, then each metric side by side with its change.
- For a sweep, the comparison charts each metric against the swept variable (for example
  durability against offline fraction from 5% to 40%), so the point where a goal starts failing
  shows directly.

### Simulation mandate

This is not a whiteboard exercise: the simulation runs on one M1 Max. Because 100,000 real nodes and
100 TB are out of reach, the first design tasks are:

- **A. Simulate the fleet.** Represent 100,000 nodes and their churn (10% offline, a return-time
  distribution, independent failures) as lightweight in-process actors, not OS processes. Decide the
  simulation model (discrete-event or scaled real time), the per-node state, and the network and
  message model.
- **B. Simulate the corpus.** Generate about 1 billion addressable assets deterministically from a
  seed: a synthetic site generator producing a crawlable link graph of website.com pages, with all
  the mess listed under [Corpus](#corpus), with each asset as metadata plus a content hash, and real
  bytes only for a small sampled fraction, to keep disk use sane. Decide how to model the size
  distribution, link structure, and dedup opportunities.
- **C. Instrument.** Measure the properties that matter: crawl completeness, dedup correctness,
  durability under churn (replica counts over time), recovery time after node loss, read
  availability, and read tail latency.
- **D. Full scale by proxy.** Decide which technique produces each task C measurement at full scale,
  and the validation that shows it matches full-fidelity simulation.

### Working model and tech stack

A hard constraint. The project setup comes from the template's `CLAUDE.md`, `docs/rules/` and
`.claude/`, in four layers.

Process (an LLM with a human in the loop):

- Work starts in plan mode; an approved plan lands in `docs/plans/` and changes in place until pushed.
- Make the change, say what to check, and wait. The human runs manual tests; tests longer than a few
  steps live in `docs/manual-tests/` with a Runs table.
- Test tool behavior before designing on it, and record the result.
- Pace: stop after two failed fixes or about 20 minutes on one problem, and report the fixes tried.
- Work visibly: file changes through the Edit tool, analysis the docs cite becomes tested tooling,
  and a one-off script runs only with its full path and purpose named.
- A delivery note after each step or phase, never claiming more verification than happened.

Rules and constraints for the LLM:

- `CLAUDE.md` as the entry point: an "Always" list, a "Read before" table mapping rules to the work
  they govern, the skills, the tasks, and the layout.
- Verify before stating: a derived value counts as fact only after a check against an observable;
  anything else carries the word "unvalidated".
- Smallest surface that does the job: name an aid's consumer and what breaks without it.
- Security first: default-deny, scoped Deno permissions, install nothing without asking.
- Git only on request, the message shown first, no AI attribution anywhere.
- Skills: docs-review on every docs change, security-audit before publishing.

Preferred tech stack:

- Deno 2.9.8 or later for every task, script and test; never Python, perl, npm, npx or shell
  scripts, including throwaway work.
- TypeScript strict: no `any`, every function states its return type (`deno lint` rules
  `explicit-function-return-type`, `explicit-module-boundary-types`).
- Declarative style: expressions over accumulating loops, data over repeated statements, small
  generators plus iterator helpers for stepwise sequences.
- Zod (`jsr:@zod/zod@4`) as the one source of truth for every data shape, in a model module.
- Imports limited to relative files, `node:assert/strict`, pinned `jsr:@std/*`, Zod, and approved
  additions (below); a committed, frozen `deno.lock`.
- One entry point per `deno task` through `runTask()`, `src/` grouped by concern with no loose
  files, `test/` mirrors `src/`, and `deno task lint` as the gate before every commit.

Docs discipline:

- Everything in `docs/`, reachable from `docs/README.md`: ADRs (`docs/adr/NNNN-slug.md`), plans,
  delivery notes, learnings, manual tests.
- No em dashes, impersonal, active voice, plain and specific, footnotes for outside sources;
  `lint:docs` checks what it can mechanically.

### Additional tech and algorithms

Beyond the template stack:

- The simulation will need more than the template stack, and proven implementations beat writing
  hard algorithms from scratch. Consensus in particular (if the design needs it) comes from an
  existing library, not a hand-written Raft.
- Fit test for any addition: it runs inside the simulation's virtual clock and simulated network
  (pluggable transport and timers), stays deterministic under a seed, and costs little enough for
  100,000 simulated nodes. A library that fails this test can still serve as a reference design or a
  cross-check outside the simulation.
- Each addition gets a short spike, an ADR (what, why, alternatives, license, maturity), an entry in
  `docs/requirements.md`, and an explicit go-ahead before install. Where it conflicts with a template
  rule (for example the jsr-only import list, or no npm), the ADR states the exception. The
  [toolchain rule](../rules/toolchain.md#additional-tech-and-algorithms) holds this process.
- Candidates so far, each still to evaluate:
  - **Consensus** (Raft or similar) for the coordination group, with injectable transport and clock.
  - **celld**[^celld]: self-hosted, distributed Durable Objects; each cell is a single-owner object
    with its own SQLite, ownership fenced by epoch, and a write acknowledged only once it survives a
    failure. A standalone beta daemon (v0.6.3, Apache-2.0) that needs an object-storage bucket outside
    dev mode and runs in real time, so it does not fit as the engine for a deterministic
    100,000-node simulation. Possible roles: reference design for single-owner state and fencing, or
    a small real-time cross-check of the simulated model.
  - **Rivet**[^rivet]: virtual actors in the Orleans style, each with in-memory state plus its own
    SQLite, addressed by key, hibernating when idle. Needs a Rust control plane and an S3 or
    filesystem backend, runs on Node or Bun (no Deno), Apache-2.0. Not a fit inside the simulation;
    reference design for actor placement and hibernation, and its Epoxy store (EPaxos-based) as a
    consensus reference.
  - **Terse Durable Actors**[^terse]: TypeScript and Python actors in the style of Durable Objects,
    one request at a time each, `@Persisted` fields loaded on demand, snapshots to cloud storage. A
    Bun-hosted server, MIT. Not a fit inside the simulation; reference for the on-demand load and
    persisted-field model.
  - **Leads from the object-storage-native list**[^awesome-os] and its Hacker News
    discussion[^hn-os]: embedded stores (SlateDB, Tonbo, Graft, wal3), usable only if their storage
    I/O can run on a simulated backend, and the S3 WAL Collection's TLA+ specifications as a model for
    checking the design formally. The thread's main criticism of per-actor databases (no query across
    actors' state) applies to any per-node store here.
  - **Others as the implementation finds them:** hashing (SHA-256 or BLAKE3), erasure coding if the
    design chooses it over replication, quantile sketches for tail latency, and charting for the
    report.

### Candidate design direction

One option among several: weigh the alternatives before committing. The following is one coherent
design, a baseline to compare against, not a decision already made. At each point the main
alternative appears beside it; choose deliberately and record the choice as an ADR. Replication factor
k and the frontier-consistency choice are the two decisions with the most leverage on the task C
numbers; justify those explicitly.

- **Store:** content-addressed and immutable (key = hash(bytes)) gives free dedup, integrity by
  re-hash, idempotent retries, and no cache-coherence problem. Alternative: a URL-keyed mutable store
  (simpler addressing, but it reintroduces update consistency and cache invalidation).
- **Chunks:** the store splits every file into fixed-size content-addressed chunks under a per-file
  Merkle manifest, and the chunk, not the file, is the unit of placement, replication, and repair.
  This answers files larger than a node and allows parallel, resumable reads. Alternative:
  content-defined chunking (better dedup across similar files, more complex).
- **Placement:** derived from a consistent-hash ring (a key's holders are its k successors), not
  stored. Alternative: a replicated placement table or directory service (explicit control, but its
  own consistency to maintain).
- **Frontier and seen-set:** sharded by hash(canonical URL), single-owner-plus-lease, eventual,
  tolerating rare duplicate crawls because a redundant fetch costs little. Alternatives: a Raft group
  per shard for exactly-once dedup (stronger guarantee, higher coordination cost), or a fully
  decentralized DHT frontier.
- **Coordination:** a small Raft group holding only leases plus fencing tokens, the completion
  watermark, and the manifest root hash. Alternative: no central coordination at all (pure gossip or
  DHT), trading the clean completion signal for full decentralization.
- **Durability:** a background repair loop that keeps the replica count at k forever; crawl, then
  serve while repairing. Alternative: erasure coding instead of k-way replication (less storage per
  unit of durability, more repair complexity).
- **Ingress:** the client contacts any online node, which locates and fetches the chunks for it, with
  a single Merkle root hash committing the whole mirror, which the client can verify. Alternative:
  the client fetches chunks from their holders directly, in parallel, removing the extra hop.

### What done looks like

A `deno task` that runs the simulated crawl to completion over the virtual fleet and corpus, a
second that serves and verifies reads under churn, a third that redeploys the mirrored site from the
nodes and checks it against the original (every URL returns the same bytes, content type, and
redirect behavior), and a report showing completeness, durability, recovery, round-trip fidelity,
and latency numbers against the constraints above. Every number in the report holds at the target
scale and names the technique and validation behind it. Every run takes adjustable variables,
writes its own report, and compares with other runs.

## Verification

For Deliverable 1:

- `deno task lint` passes: fmt, lint (return types, no `any`), type-check, tests, `lint:docs`,
  `lint:security`.
- Every lint rule has a test that shows it failing on a probe string.
- `deno task doctor` reports every requirement as met on this machine.
- The docs render in VS Code's preview, and every page is reachable from `docs/README.md`.
- Still to check by hand: the README and `CLAUDE.md` read correctly for a newcomer to the repo.

## Order of work

0. Deliverable 1, project setup (above), ending with a commit and the GitHub repo only on explicit
   request.
1. Deliverable 2, the system design doc, `docs/design.md`, linked from `docs/README.md`: the design
   of the system, its components, and how it works, written before any simulation code and kept in
   step with the code after. Contents:
   - Overview: what the system does, the target scale table, and the goals in priority order.
   - Components: for each one (crawler workers, frontier and seen-set shards, coordination group,
     chunk store, manifest, repair loop, serve path, redeploy), its job, the state it owns, where
     that state lives, and how it fails and recovers.
   - How it works, end to end, each as a Mermaid sequence or flow diagram with prose: crawl from the
     seed to the completion signal, a file becoming chunks on nodes, a client read with
     verification, repair after a node goes offline and comes back, and redeploying the site from
     the nodes.
   - Consistency model: what each piece of shared state guarantees and why that suffices.
   - Failure handling: the 10% offline churn, corrupt bytes, duplicate crawls, crawler traps.
   - The answer to each hard problem in this plan, linked to the ADR that decides it.
   - The simulation: how the fleet, the corpus and the network run as a simulation, and how it
     reaches full-scale behavior by proxy (the techniques and the validation).

   The doc explains; the ADRs decide. A decision still open shows in the doc as open, with its
   options, until its ADR lands.
2. Decide the simulation model (task A) and the corpus generator (task B) as ADRs, each with its own
   plan in plan mode, and update the design doc with each.
3. Stand up the fleet simulation and the synthetic corpus before any crawl logic.
4. Add crawl, chunked store, serve, and the repair loop to the simulation, measuring the task C
   properties at each step.
5. Add the redeploy path last and check round-trip fidelity against the synthetic original.
6. At every step: work on that deliverable's `NNN-<slug>` branch; stop, report what to check, and
   ask before any commit or remote change.

[^celld]: celld, Deno, <https://github.com/denoland/celld>
[^rivet]: Rivet, rivet-dev, <https://github.com/rivet-dev/rivet>
[^terse]: Durable Actors, TerseAI, <https://github.com/TerseAI/durable-actors>
[^awesome-os]: awesome-object-storage-native, elyase, <https://github.com/elyase/awesome-object-storage-native>
[^hn-os]: Hacker News discussion of the object-storage-native list, <https://news.ycombinator.com/item?id=49980399>
