# TODO

Every task the [project plan](docs/plans/2026-11-30-project-plan.md) lists, in its order of work, as
of 2026-11-30. Mark a task done with `[x]` instead of deleting it, and link the delivery note that
records it.

## Deliverable 1: project setup

Branch `001-project-setup`. Recorded in the [project setup delivery note](docs/notes/2026-11-30-project-setup.md):

- [x] 0. Handover: copy the memory note, rename the folder, open it in a new VS Code window.
- [x] 1. Confirm the folder path and read the plan.
- [x] 2. Read the template's source for each carried-over file and write the adapted version.
- [x] 3. Run `deno task lint` until it passes, and `deno task doctor`.
- [x] 4. Run the docs-review and security-audit skills, and fix what they find.
- [x] 5. Write the delivery note.
- [x] 6. Stop and report what to check by hand.
- [x] Check by hand: the README and `CLAUDE.md` read correctly for a newcomer to the repo.
- [x] Check by hand: the docs render in VS Code's preview (tables, footnotes, links from
      `docs/README.md`).
- [x] Check by hand: in a Claude Code session started here, `.claude/settings.json` takes effect
      (`curl` refuses, `git commit` prompts).
- [x] 7. On request: `git init`, create the branch `001-project-setup`, show the first commit
      message, and commit there.
- [x] 7. After review: point `main` at the same commit.
- [x] 8. On an explicit yes: `gh repo create kabootit/distributed-system-simulation --public` and add
      the remote; on a further explicit yes, push `001-project-setup` and `main`.
- [x] Decide at repo creation whether the GitHub repo takes issues and pull requests, and confirm
      its "automatically delete head branches" setting is off, so deliverable branches stay.
      Decided: issues, wiki, projects and discussions off (`gh repo edit`), pull requests off (web
      settings); automatic deletion of head branches off.

## Deliverable 2: the system design doc

`docs/design.md`, linked from `docs/README.md`, written before any simulation code
([project plan](docs/plans/2026-11-30-project-plan.md#order-of-work),
[deliverable plan](docs/plans/2026-11-30-design-doc.md)):

- [x] Branch `002-design-doc` from `main`.
- [x] Plan in plan mode, approved, saved as `docs/plans/2026-11-30-design-doc.md`.
- [x] `deno task estimates`: the closed-form estimates the doc cites, tested, with a check that the
      doc carries the task's table verbatim.
- [x] Overview: what the system does, the target scale table, the goals in priority order.
- [x] Components: crawler workers, frontier and seen-set shards, coordination group, chunk store,
      manifest, repair loop, serve path, redeploy; for each, its job, the state it owns, where that
      state lives, and how it fails and recovers.
- [x] How it works, end to end, each a Mermaid diagram with prose:
  - [x] crawl from the seed to the completion signal;
  - [x] a file becoming chunks on nodes;
  - [x] a client read with verification;
  - [x] repair after a node goes offline and comes back;
  - [x] redeploying the site from the nodes.
- [x] Consistency model: what each piece of shared state guarantees and why that suffices.
- [x] Failure handling: the 10% offline churn, corrupt bytes, duplicate crawls, crawler traps.
- [x] The answer to each hard problem, with what decides it.
- [x] The simulation: how the fleet, corpus and network run, and how the proxy reaches full-scale
      behavior (techniques and validation).
- [x] Open decisions shown as open, with their options, until their ADRs land.
- [x] Docs index, Terms, architecture, `CLAUDE.md` and README updated for the design doc.
- [x] Types rule (`docs/rules/types.md`), added during review; code moved to `types/` files, with
      literal rule and check names, enforced by structure tests and `lint:security`.
- [x] Check by hand: the five diagrams render and read top to bottom.
- [x] Check by hand: the design doc reads clearly for a newcomer and for a blog reader.
- [x] Check by hand after the push: the diagrams on GitHub, in light and dark mode.
- [x] Delivery note ([2026-11-30](docs/notes/2026-11-30-design-doc.md)).
- [x] On request: commit on `002-design-doc`; after review, fast-forward `main`; push both on a
      further request.

## Deliverable 3: the simulation model (task A)

ADR-0002 and the spike that measures it
([deliverable plan](docs/plans/2026-11-30-simulation-model.md)):

- [x] Branch `003-simulation-model` from `main`.
- [x] Plan in plan mode, approved, saved as `docs/plans/2026-11-30-simulation-model.md`.
- [x] The spike: seeded random streams and samplers, the event queue, the fleet and its churn, with
      tests.
- [x] `deno task measure:churn`: run both downtime distributions at 100,000 nodes and record the
      throughput, memory per node and observed offline share.
- [x] ADR-0002 from the results, with each default and its reasoning.
- [x] Design doc, project plan run variables, docs index, architecture and `CLAUDE.md` updated.
- [x] `docs-review` and `security-audit` skills run, findings fixed.
- [x] Delivery note ([2026-11-30](docs/notes/2026-11-30-simulation-model.md)).
- [x] Check by hand: the ADR's defaults read as reasonable, and the design doc's changes read
      clearly.
- [x] On request: commit on `003-simulation-model`; after review, fast-forward `main`; push both on
      a further request.
- [x] Check by hand after the push: the ADR and the design doc on GitHub.

## Deliverable 4: the corpus generator (task B)

ADR-0003 and the generator it decides
([deliverable plan](docs/plans/2026-11-30-corpus-generator.md)):

- [x] Branch `004-corpus-generator` from `main`.
- [x] Plan in plan mode, approved, saved as `docs/plans/2026-11-30-corpus-generator.md`.
- [x] The generator: hash, layout, assets, links, `respond`, statistics, with tests.
- [x] `deno task corpus:stats` at the target scale; tune the kind mix and medians to the targets;
      record the results.
- [x] ADR-0003 from the results, with each default and its reasoning.
- [x] Design doc, project plan run variables, docs index, architecture, `CLAUDE.md` and README
      updated.
- [x] `docs-review` and `security-audit` skills run, findings fixed.
- [x] Delivery note ([2026-11-30](docs/notes/2026-11-30-corpus-generator.md)).
- [x] Check by hand: the defaults and mess mix read as a plausible large site, and the design doc's
      changes read clearly.
- [x] On request: commit on `004-corpus-generator`, fast-forward `main`, push both.
- [x] Check by hand after the push: the ADR and the design doc on GitHub.

## Deliverable 5: full scale by proxy (task D)

ADR-0004, the cost model and the spike that validates it
([deliverable plan](docs/plans/2026-12-07-full-scale-by-proxy.md)):

- [x] Branch `005-full-scale-by-proxy` from `main`.
- [x] Plan in plan mode, approved, saved as `docs/plans/2026-12-07-full-scale-by-proxy.md`.
- [x] The snapshot hook in `runChurn`, `src/proxy/` (availability and permanent loss) and the cost
      model, with tests.
- [x] `deno task measure:proxy`: scan, sample and exact analysis for k from 1 to 10 at 10^9 chunks;
      permanent loss by direct simulation and importance sampling; record the results.
- [x] `deno task measure:churn` rerun: no throughput regression from the snapshot hook.
- [x] Found by the spike and fixed: churn started each offline node on a fresh period and took
      days to settle; nodes now start in their long-run state, and ADR-0002 notes the change.
- [x] `deno task cost`: each measurement's full-fidelity cost at full scale, carried verbatim by
      ADR-0004.
- [x] ADR-0004 from the results: the rule, the technique and validation per measurement, the
      tolerances, the histogram, and the `fidelity` and `sliceShare` defaults.
- [x] Design doc, project plan run variables, docs index, architecture, `CLAUDE.md` and README
      updated.
- [x] `docs-review` and `security-audit` skills run, findings fixed.
- [x] Delivery note ([2026-12-07](docs/notes/2026-12-07-full-scale-by-proxy.md)).
- [x] Check by hand: the ADR's table reads as a defensible answer for each measurement, and the
      design doc's changes read clearly.
- [x] On request: commit on `005-full-scale-by-proxy`, fast-forward `main`, push both.
- [x] Check by hand after the push: the ADR and the design doc on GitHub.

## Deliverable 6: the crawl decisions

ADR-0005 (frontier and seen-set), ADR-0006 (coordination and the completion signal), ADR-0007 (the
crawler's rules) and the spike that measures them
([deliverable plan](docs/plans/2026-12-07-crawl-decisions.md)):

- [x] Branch `006-crawl-decisions` from `main`.
- [x] Plan in plan mode, approved, saved as `docs/plans/2026-12-07-crawl-decisions.md`.
- [x] The crawler's rules (canonicalization, scope, limits) and their score against ground truth,
      with tests.
- [x] The frontier shards, the modeled coordination group and the crawl loop on the event queue,
      with tests.
- [x] `deno task measure:crawl`: the rules' score, the batching validation, the baseline under
      churn, and the rates the cost model needs; record the results.
- [x] Cost model inputs measured, `deno task cost` rerun, ADR-0004's tables and batching row
      updated.
- [x] Found by the spike and changed: completion by each shard's quiet interval (two idle
      snapshots of every shard never came under harsh churn); a depth limit of 32 in place of a
      pattern budget and a hop limit; batched events count a leaving worker's fetches.
- [x] Added in review: `measure:crawl` times the crawl's link work across the machine's cores, with
      tests; the task holds `--allow-read=src` for its worker threads.
- [x] ADR-0005, ADR-0006 and ADR-0007 from the results.
- [x] Design doc, project plan run variables, docs index, architecture, `CLAUDE.md` and README
      updated.
- [x] `docs-review` and `security-audit` skills run, findings fixed.
- [x] Delivery note ([2026-12-07](docs/notes/2026-12-07-crawl-decisions.md)).
- [x] Check by hand: each ADR's justification reads as defensible, and the design doc's changes
      read clearly.
- [x] On request: commit on `006-crawl-decisions`, fast-forward `main`, push both.
- [x] Check by hand after the push: the ADRs and the design doc on GitHub.

## Deliverable 7: the crawl at full scale

ADR-0008 and the crawl that runs 10^9 assets inside two hard limits, 10 minutes of wall time and
16 GB ([deliverable plan](docs/plans/2026-12-07-crawl-at-full-scale.md)):

- [x] Branch `007-crawl-at-full-scale` from `main`.
- [x] Plan in plan mode, approved, saved as `docs/plans/2026-12-07-crawl-at-full-scale.md`.
- [x] `drawLinks`: a page's links as classes and numbers, with `linksOf` on top and unchanged.
- [x] Compact keys for every URL, and the frontier's seen bits, key set and chunked queues.
- [x] The fetch work by text and by ids, with exact agreement on every URL of a small corpus.
- [x] The id path inline in the loop: every count identical to the text path at 10^6 assets.
- [x] The fetch work on worker threads ahead of the loop: every count identical at any thread
      count.
- [x] `deno task crawl`, with its two limits.
- [x] Found while measuring and changed: fetches read the frontier's seen bits and send a link to
      a URL already seen as its shard alone; a result carries totals per batch; duplicate fetches
      are fetches beyond one per URL done; one draw for a batch's fetch time; the frontier's
      queues staged and flat; lease and park timers in lanes beside the event heap.
- [ ] Validation at 10^7 assets: `deno task measure:crawl --assets=10000000`, once. Not done,
      and dropped: the run needs about 44 minutes, and the limit of 10 minutes holds for every
      run. Started on 2026-12-07 and stopped at 29 minutes. Validation against the text path
      rests on 10^6 assets.
- [x] `measure:crawl` refuses a run it expects to pass 10 minutes, and stops its crawls at the
      limit.
- [ ] The first gate: three runs at 10^8 assets, each 30 s or less, predicting 12 GB or less at
      10^9. Not met on 2026-12-07: 64 s and 3.2 GB at 10^8 assets, with every check passing. The
      loop's own thread is the limit, whatever the thread count. The continuation's gate, below,
      replaced it.
- [x] One run at 10^9 assets, asked for with the gate not met (2026-12-07): stopped at the
      600 s limit with 968,686,955 of 990,000,000 assets done and 11.16 GB at its highest;
      zero sample mismatches. The one-loop engine fails the limit by about 3%. Decided the same
      day: split the loop across threads (the plan's continuation).
- [x] The 5 ms floor on message delays, a random stream per process, delays from a hash; the
      mailboxes and the barrier on shared memory, with tests.
- [x] The windowed engine on one thread: shards and the group as processes, inline fetches;
      against the one-loop reference (the same assets and outcomes without churn; duplicates
      within 30% under harsh churn).
- [x] The windowed engine on threads: every count identical on 1, 2, 3 and 4 loop threads in
      tests, and on 3 at 10^6 assets.
- [x] Fetch threads over shared slots; both layouts measured at 10^8 assets (62.8 s with fetches
      on the loop threads, 43.1 s on 3 loop and 5 fetch threads); the faster one the default.
- [x] The old pool removed; `crawl.ts` back to a synchronous loop; scenarios and `measure:crawl`
      run the windowed engine beside the one loop (22 crawls, 16 mirror checks).
- [x] The new gate: 10^8 assets in 45 s or less. Met: 43.1 s.
- [x] Three runs at 10^9 assets inside 10 minutes and 16 GB, every reachable asset done, zero
      sample mismatches: 443.5 s and 13.78 GB, 434.8 s and 13.26 GB, 430.5 s and 13.90 GB
      (2026-12-07). One earlier run, a build before: 438.0 s and 14.06 GB.
- [x] Cost model inputs measured, `deno task cost` rerun, ADR-0004's tables updated.
- [x] ADR-0008; the notes in ADR-0002; ADR-0005's seen-set section and tables; ADR-0007's
      deepest asset.
- [x] Design doc, requirements, docs index, architecture, `CLAUDE.md` and README updated.
- [x] `docs-review` and `security-audit` skills run, the fault pass done, findings fixed.
- [x] Delivery note.
- [x] Check by hand: ADR-0008 reads as a defensible answer, the `--allow-read=src` grant on
      `crawl`, the full-scale tables, the 5 ms floor in ADR-0002, the limit on every run, and the
      deepest asset at half the depth limit (ADR-0007), which stays at 32.
- [x] On request: commit on `007-crawl-at-full-scale`, fast-forward `main`, push both.
- [x] Check by hand after the push: the ADRs and the design doc on GitHub.

## Deliverable 8: run configuration, the run folder and compare

ADR-0009, `deno task run` and `deno task compare`
([deliverable plan](docs/plans/2026-12-07-run-configuration.md)). Sweeps and charts come later:

- [x] Branch `008-run-configuration` from `main`.
- [x] Plan in plan mode, approved, saved as `docs/plans/2026-12-07-run-configuration.md`.
- [x] A deadline on the calling thread, so loop threads stuck at the barrier stop at the wall
      limit; Deliverable 7's fault 12 turns a test red.
- [x] Zod 4 (`jsr:@zod/zod@4`), with `deno.lock` committed and frozen, and its requirements row.
- [x] One schema for the run variables that built code reads: names, units, ranges, defaults
      from the code's constants.
- [x] Presets (`target`, `quick`, `harsh-churn`), config files in `configs/`, `--set` overrides.
- [x] `deno task run`: the estimate first, a refusal past the limits, and
      `runs/<time>-<name>/` with `config.json`, `results.json` and `report.md`.
- [x] Each metric with its goal, verdict, technique and validation; the task C metrics not built
      yet shown as such; two closed forms beside their metrics.
- [x] `deno task compare <run> <run> ...`.
- [x] The runs: `quick`, `harsh-churn`, a compare, `measure:crawl` once on the final build (all
      22 crawls and 16 checks, 4 min 43 s), and one `target` run with its full-scale report
      (403.9 s, 13.93 GB, pass).
- [x] ADR-0009; requirements, design doc, project plan, architecture, `CLAUDE.md`, README, Terms.
- [x] The manual test `docs/manual-tests/run-and-compare.md`.
- [x] `docs-review` and `security-audit` skills run, the fault pass done, findings fixed.
- [x] Delivery note.
- [x] Check by hand, through the manual test: the report, the write grant and lockfile, ADR-0009.
- [ ] On request: commit on `008-run-configuration`, fast-forward `main`, push both.
- [ ] Check by hand after the push: ADR-0009 and the changed docs on GitHub.

## Decisions

Each as an ADR, with its own plan in plan mode where the plan says so, and the design doc updated
with each. Each plan names its deliverable's branch, numbered on from `003`:

- [x] Task A, the simulation model: discrete-event or scaled real time, per-node state, the network
      and message model (Deliverable 3, above; [ADR-0002](docs/adr/0002-simulation-model.md)).
- [x] Task B (Deliverable 4, above; [ADR-0003](docs/adr/0003-corpus-generator.md)), the corpus generator: size distribution, link structure, dedup opportunities, the mess
      and its shares, ground-truth labels.
- [x] Task D, full scale by proxy: the technique behind each task C measurement, and its validation
      (Deliverable 5, above; [ADR-0004](docs/adr/0004-full-scale-by-proxy.md)). Still owed by later
      deliverables: the batching validation (crawler) and the histogram validation (serve path).
- [ ] Replication factor k, justified explicitly.
- [x] Frontier and seen-set consistency, justified explicitly (Deliverable 6, above;
      [ADR-0005](docs/adr/0005-frontier-and-seen-set.md)).
- [ ] Store: content-addressed and immutable, or the alternative.
- [ ] Chunks: fixed-size or content-defined, and the per-file manifest.
- [ ] Placement: consistent-hash ring, or a placement table or directory.
- [x] Coordination: a small Raft group, or none (gossip or DHT) (Deliverable 6, above;
      [ADR-0006](docs/adr/0006-coordination-and-completion.md), with the group as a model).
- [ ] Durability: k-way replication with a repair loop, or erasure coding.
- [ ] Ingress: through any online node, or direct to the chunk holders.
- [ ] Hard problem: files larger than a node (splitting, placement by free space, reassembly and
      verification).
- [ ] Hard problem: the round trip (what the crawl captures, how a request for the original URL
      becomes the right bytes and headers).
- [ ] Hard problem: small objects at scale (packing, and its effect on dedup and repair).
- [ ] Hard problem: the manifest as big data (distributed, replicated, repaired).
- [ ] Hard problem: corrupt or wrong bytes (verify every read, replace a bad copy).
- [x] Hard problem: crawl edge cases (canonicalization, many URLs per content, redirect chains,
      endless generated pages): [ADR-0007](docs/adr/0007-crawler-rules.md).
- [x] Hard problem: knowing when the crawl ends, while workers and frontier owners join and leave:
      [ADR-0006](docs/adr/0006-coordination-and-completion.md).
- [x] Hard problem: simulation limits (100,000 actors and a billion virtual assets in one machine's
      memory and time): [ADR-0002](docs/adr/0002-simulation-model.md),
      [ADR-0003](docs/adr/0003-corpus-generator.md) and
      [ADR-0004](docs/adr/0004-full-scale-by-proxy.md).
- [ ] Every run-variable default the plan marks "ADR".

## Additional tech

Each candidate through the [toolchain process](docs/rules/toolchain.md#additional-tech-and-algorithms):
spike, ADR, requirements entry, go-ahead.

- [ ] Consensus library (Raft or similar) with injectable transport and clock, if the design needs
      consensus.
- [ ] celld: reference design for single-owner state and fencing, or a small real-time cross-check.
- [ ] Rivet: reference for actor placement and hibernation; Epoxy as a consensus reference.
- [ ] Terse Durable Actors: reference for on-demand load and persisted fields.
- [ ] Object-storage-native leads: SlateDB, Tonbo, Graft, wal3 (only with a simulated storage
      backend); the S3 WAL Collection's TLA+ specifications for checking the design formally.
- [ ] Hashing: SHA-256 or BLAKE3.
- [ ] Erasure coding, if the design chooses it over replication.
- [ ] Quantile sketches for tail latency.
- [ ] Charting for the report.
- [x] Zod 4 (`jsr:@zod/zod@4`), asking before the install, with the first data shape in
      `src/model/schemas.ts` (Deliverable 8, above;
      [ADR-0009](docs/adr/0009-run-configuration-and-reports.md#zod)).

## Build

The plan's steps 3 to 5, plus the runs, reports and validation they need, each deliverable on its
own `NNN-<slug>` branch:

- [ ] Step 3: stand up the fleet simulation (task A) before any crawl logic.
- [ ] Step 3: stand up the synthetic corpus (task B): every asset a pure function of (seed, asset
      id).
- [ ] Corpus statistics check: a default sample of about 10 million ids, and an optional exact pass
      over all 1 billion.
- [ ] First measurement: events per second and bytes per asset on this machine; revise the resource
      budget (16 GB, minutes) and drop its "unvalidated" label only where the measurement supports it.
- [x] Run configuration: one Zod schema (names, units, defaults, ranges), JSON config files, presets
      (`target`, `quick`, `harsh-churn`), `--set` overrides; same configuration and seed give
      the same results (Deliverable 8, above).
- [ ] Sweeps: one or more variables over a list of values, one run per combination, with the
      10-minute limit on a sweep decided first.
- [x] Run output: `runs/<time>-<name>/` with `config.json`, `results.json` (Zod schema) and
      `report.md` (configuration differences, task C metrics, pass or fail per goal, technique and
      validation per number, the run's own cost) (Deliverable 8, above).
- [x] `deno task compare <run> <run> ...` (Deliverable 8, above).
- [ ] Charts of each metric against a swept variable.
- [ ] Step 4: the crawl. Its decisions and a spike at 10^6 assets exist (Deliverable 6). The build
      owes, first: a crawl that fits a run's budget at 10^9 assets (the spike's would take about 6
      hours on one core and far over 16 GB), or a changed budget. Measured so far: the link work
      runs about 6 times faster on 10 cores. Then: page bytes rendered and parsed; compact keys
      for the URLs that are not assets; membership change for the coordination group.
- [ ] Step 4: the chunked store.
- [ ] Step 4: the serve path.
- [ ] Step 4: the repair loop.
- [ ] Task C, measured at each step: crawl completeness, dedup correctness, durability under churn,
      recovery time, read availability, read tail latency.
- [ ] Step 5: the redeploy path, and round-trip fidelity against the synthetic original (same bytes,
      content type and redirect behavior for every URL).
- [ ] Validate each proxy technique against full fidelity at the largest scale where both fit, within
      a stated tolerance.
- [ ] Closed-form estimates beside every simulated value.
- [ ] Rare events (permanent loss) from exact analysis plus importance sampling.
- [ ] Opt-in full-fidelity run at full scale, printing its expected time and memory first.
- [ ] What done looks like: a crawl task, a serve-and-verify task, a redeploy-and-check task, and a
      report whose every number holds at the target scale and names its technique and validation.

## Tooling

- [x] With the first simulation task: `lint:security` checks that no simulation task holds
      `--allow-net` and that its `--allow-write` names `runs` only. Done with `measure:churn`
      (Deliverable 3): no task may hold `--allow-net`, and write grants may name only `runs` or
      `build`.

## Untested

- [ ] Clean-machine setup: confirm `docs/requirements.md` is complete on a Mac or user account
      without Deno.
- [ ] Other platforms: Deno runs on Linux and Intel Macs, and `doctor` only warns there; no run has
      tried either.
