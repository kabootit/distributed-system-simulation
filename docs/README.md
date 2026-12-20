# Documentation

Everything written about this project lives here. Start with the plan, which states the problem and
the order of work; the rules apply to all work in the repo.

## Overview

- [Project plan](plans/2026-11-30-project-plan.md): the approved plan, with the problem the simulation
  answers, the target scale, the run variables, and the order of work.
- [System design](design.md): what the system does, its components, how they work together, the
  decisions still open, and the closed-form estimates behind them.
- [Requirements](requirements.md): what to install first, and how `deno task doctor` checks it.
- [Architecture](architecture.md): where the code lives and the rules for its layout.

## Terms

Words this project uses in its own sense, alphabetically. Pages use them without explaining them each
time; this table explains them. Terms join the table as the design introduces them.

| Term | Meaning |
| --- | --- |
| asset | One file of the site to mirror, at one canonical URL: a page, image, video, audio file or document |
| at-least-once | The crawl's guarantee: a worker fetches every URL once or more, never zero times; a batch whose lease runs out goes out again, and a repeat fetch writes nothing new ([ADR-0005](adr/0005-frontier-and-seen-set.md)) |
| backbone | The corpus's link tree: each page links to its child pages and its own resources, computed from ids, so every non-orphan asset is reachable from the seed ([ADR-0003](adr/0003-corpus-generator.md#the-id-layout)) |
| batch | Up to 64 pending URLs a frontier shard leases to one worker for a limited time ([ADR-0005](adr/0005-frontier-and-seen-set.md#batches-and-their-leases)) |
| canonical URL | The one form every spelling of a URL reduces to: resolved, on the one origin, lowercase, without fragment, trailing slash or tracking parameters ([ADR-0007](adr/0007-crawler-rules.md#canonical-urls)) |
| chunk | A fixed-size, content-addressed piece of a file; in the candidate design, the unit of placement, replication and repair |
| compact key | A URL as two small numbers and no text: an asset's id, or a code for one of website.com's other URL shapes and the number its path carries; exact and reversible ([ADR-0008](adr/0008-crawl-at-full-scale.md#compact-keys)) |
| completion watermark | The coordination group's record that the crawl has ended, set once, when every shard's quiet interval covers one instant ([ADR-0006](adr/0006-coordination-and-completion.md#the-completion-signal)) |
| content id | The integer that names an asset's bytes: its own id, or a shared id that duplicates of the same kind have in common; it stands for the SHA-256 of virtual bytes ([ADR-0003](adr/0003-corpus-generator.md#duplicate-content)) |
| coordination group | The few nodes that run a consensus protocol for the values that need agreement: leases, fencing tokens, the completion watermark and the mirror's root hash |
| corpus | The synthetic website.com: every asset, link and URL a seeded generator defines, with each URL's ground-truth class |
| cost model | Each measurement's full-fidelity work at full scale, in time and memory at rates measured on this machine, from which `auto` fidelity chooses ([ADR-0004](adr/0004-full-scale-by-proxy.md#the-cost-model)) |
| cross-link | A page's link to a target drawn log-uniformly over the whole site, so low ids (the home page, shared navigation) draw most inbound links |
| depth | A URL's link depth: how many links from the seed the crawl followed to first find it, which can exceed the shortest path; the depth limit is the deepest the crawl follows ([ADR-0007](adr/0007-crawler-rules.md#the-depth-limit)) |
| episode | A chunk's degraded spell: from the moment it loses one copy until every copy is back, or all are gone; the unit of importance sampling for permanent loss ([ADR-0004](adr/0004-full-scale-by-proxy.md#permanent-loss)) |
| fencing token | A number that increases with every lease the coordination group grants; a holder rejects a write that carries an older one, so a stale owner cannot act |
| fetch thread | A thread of the simulation that does fetch work (answer a URL, judge the answer, list its links) for the loop threads, in any order, since the work depends only on the URL ([ADR-0008](adr/0008-crawl-at-full-scale.md#fetch-threads)) |
| fidelity | How a run produces a measurement: `full`, every event of the system at full scale; `slice`, full-fidelity slices; or `auto`, full fidelity where it fits the budget and a validated proxy elsewhere (`fidelity`, [ADR-0004](adr/0004-full-scale-by-proxy.md#the-rule)) |
| fleet | The roughly 100,000 simulated nodes, together the only storage and compute in the system |
| frontier | The URLs found but not yet crawled, sharded by the hash of the canonical URL |
| full-fidelity slice | A random set of nodes or shards, always including the busiest, that a run simulates message by message under its true full-scale load, while the rest runs as aggregate load |
| generation | A per-node counter that increments when the node returns empty, so a record of what the node held, made before the wipe, no longer matches it ([ADR-0002](adr/0002-simulation-model.md#node-state)) |
| grace period | How long the repair loop waits after a node goes offline before copying its objects elsewhere |
| holder | A node that stores a copy of an object; in the baseline, one of the first k successors of the object's key on the ring |
| id path | A fetch computed from the corpus's link draws, with no URL text: each link's class and numbers map straight to a key to follow or a reason to skip; checked against the text path on a sample ([ADR-0008](adr/0008-crawl-at-full-scale.md#links-as-ids-url-text-on-a-sample)) |
| importance sampling | Estimating a rare event's probability by making it likely on purpose and weighting each trial down by the factor that made it likelier, so the weighted mean stays unbiased ([ADR-0004](adr/0004-full-scale-by-proxy.md#permanent-loss)) |
| lease | A right that runs out unless renewed: a shard owner's right to serve its shard, granted by the coordination group, and a worker's right to a batch, granted by the shard ([ADR-0005](adr/0005-frontier-and-seen-set.md)) |
| loop thread | A thread of the simulation that runs the crawl's protocol for some of the frontier's shards, in step with the other loop threads, window by window ([ADR-0008](adr/0008-crawl-at-full-scale.md#the-windowed-engine)) |
| manifest | The map from every canonical URL to what the original site answered for it: status, headers, and the content's keys |
| Merkle root | One hash that commits a whole tree of hashes: a file's chunks, or the whole mirror's manifest pages |
| node | One simulated consumer device in the fleet: its free storage, whether it is online, and what it holds |
| pack block | A stored object that holds many small files' bytes, so each tiny file does not pay a whole object's overhead |
| preset | A named starting point for a run's configuration: `target` (every default), `quick` or `harsh-churn`; a config file and `--set` overrides go on top ([ADR-0009](adr/0009-run-configuration-and-reports.md#presets)) |
| quiet interval | The time from one idle report of a frontier shard to a later one with the same counters, during which the shard received and finished nothing ([ADR-0006](adr/0006-coordination-and-completion.md#the-completion-signal)) |
| renewal process | The churn model: each node alternates online and offline periods, each period drawn fresh from its distribution ([ADR-0002](adr/0002-simulation-model.md#churn-and-returning-nodes)) |
| repair loop | The background process on every node that keeps k good copies of each object and scrubs for corruption |
| ring | The consistent-hash ring: nodes and keys hashed onto one circle, each node owning positions in proportion to its free space; a key's successors are the nodes that follow it on the circle |
| replication factor (k) | How many copies of each object the fleet keeps (`replicationFactor`) |
| run | One execution of the simulation with one resolved configuration and seed, writing a folder under `runs/` |
| scale proxy | A technique that produces a number valid at full scale without paying full-scale cost, such as virtual bytes or implicit state; each one needs a validation against full fidelity |
| seen-set | Every canonical URL a frontier shard has ever received, so it queues each one once |
| shard | One part of a key space (URLs or content hashes) that a single owner serves at a time |
| snapshot | The fleet's state at one virtual instant during churn, which availability counts read ([ADR-0004](adr/0004-full-scale-by-proxy.md#read-availability)) |
| stream | A seeded sequence of random numbers for one purpose (churn, storage, network, corruption), so draws for one purpose never shift another's ([ADR-0002](adr/0002-simulation-model.md#determinism)) |
| text path | A fetch as a real crawler makes it: the page's links as href strings through the crawler's rules, and each URL through the simulated server; the reference the id path must agree with ([ADR-0008](adr/0008-crawl-at-full-scale.md#links-as-ids-url-text-on-a-sample)) |
| trap | A URL out of scope that a crawl must not follow forever: each trap page links to more trap pages without end, such as an endless calendar |
| unvalidated | Said of a number no check has confirmed yet; reports and notes carry the word until a validation passes ([rule](rules/verify-derived-values.md)) |
| URL class | A URL's ground-truth label from the corpus generator, such as `asset`, `variant`, `external`, `trap` or `redirectLoop`, so a run can check what the crawl kept and skipped ([ADR-0003](adr/0003-corpus-generator.md#ground-truth-and-the-server)) |
| virtual bytes | Sizes and hashes kept as numbers, so byte totals stay exact at 100 TB and 10 PB with no bytes stored |
| virtual time | The simulation's clock, which jumps from one event to the next instead of following the wall clock |
| window | 5 ms of virtual time, the shortest message delay: nothing sent in a window arrives in it, so loop threads run a window on their own and exchange messages between windows ([ADR-0008](adr/0008-crawl-at-full-scale.md#the-windowed-engine)) |

## Decisions

- [ADR index](adr/README.md): every architecture decision record, in order.

## Rules

How work happens on this project. [AGENTS.md](../AGENTS.md) summarizes them.

| Rule | Covers |
| --- | --- |
| [working-together.md](rules/working-together.md) | checking by hand first, long runs only on request, pace, working visibly, editing in place before a push |
| [git.md](rules/git.md) | git only when asked, no AI attribution, one `NNN-<slug>` branch per deliverable, kept on the remote |
| [writing-style.md](rules/writing-style.md) | no em dashes, impersonal, active voice, plain, footnotes |
| [security-first.md](rules/security-first.md) | default-deny, scoped permissions, no network, writes only to `runs/`, licensing |
| [toolchain.md](rules/toolchain.md) | Deno only; install nothing without asking; Deno 2.9.8+; how a library beyond the base stack arrives |
| [minimal-surface.md](rules/minimal-surface.md) | the smallest surface that does the job |
| [return-types.md](rules/return-types.md) | a stated return type on every function, no `any`, enforced by `deno lint` |
| [types.md](rules/types.md) | no `any` and no exceptions; types in their own `types/` files; literal types for closed sets; one typed boundary for outside data |
| [declarative-style.md](rules/declarative-style.md) | expressions over accumulating loops, data over repeated statements, a small generator for a stepwise sequence |
| [verify-derived-values.md](rules/verify-derived-values.md) | every number names its technique and validation; "unvalidated" until checked |
| [tests.md](rules/tests.md) | tests in `test/` mirroring `src/`, probes for every check, fixed seeds |
| [docs.md](rules/docs.md) | page types, ADRs, plans, delivery notes, manual tests, diagrams |

## Skills

Procedures for the checks that need judgment, each run on every change of the kind it names.
[AGENTS.md](../AGENTS.md) lists when each one applies:

| Skill | Covers |
| --- | --- |
| [docs-review.md](skills/docs-review.md) | the docs linter first, five review passes, the severity scale; run on every docs change |
| [page-types.md](skills/page-types.md) | the template for each page type, used by `docs-review` |
| [security-audit.md](skills/security-audit.md) | the judgment half of security: permissions, network, writes, imports and the lockfile, configuration input; run after a change to permissions or dependencies, and before publishing |

## Manual tests

Manual tests run by hand, step by step, each with its record of runs:
[manual tests index](manual-tests/README.md).

## Plans and delivery notes

- Plans, named `YYYY-MM-DD-<topic>.md`:
  [2026-11-30 the project plan](plans/2026-11-30-project-plan.md),
  [2026-11-30 Deliverable 2, the design doc](plans/2026-11-30-design-doc.md),
  [2026-11-30 Deliverable 3, the simulation model](plans/2026-11-30-simulation-model.md),
  [2026-11-30 Deliverable 4, the corpus generator](plans/2026-11-30-corpus-generator.md),
  [2026-12-07 Deliverable 5, full scale by proxy](plans/2026-12-07-full-scale-by-proxy.md),
  [2026-12-07 Deliverable 6, the crawl decisions](plans/2026-12-07-crawl-decisions.md),
  [2026-12-07 Deliverable 7, the crawl at full scale](plans/2026-12-07-crawl-at-full-scale.md),
  [2026-12-07 Deliverable 8, run configuration](plans/2026-12-07-run-configuration.md).
- Delivery notes, named `YYYY-MM-DD-<topic>.md` so they sort by time:
  [2026-11-30 Deliverable 1, project setup](notes/2026-11-30-project-setup.md),
  [2026-11-30 Deliverable 2, the design doc](notes/2026-11-30-design-doc.md),
  [2026-11-30 Deliverable 3, the simulation model](notes/2026-11-30-simulation-model.md),
  [2026-11-30 Deliverable 4, the corpus generator](notes/2026-11-30-corpus-generator.md),
  [2026-12-07 Deliverable 5, full scale by proxy](notes/2026-12-07-full-scale-by-proxy.md),
  [2026-12-07 Deliverable 6, the crawl decisions](notes/2026-12-07-crawl-decisions.md),
  [2026-12-07 Deliverable 7, the crawl at full scale](notes/2026-12-07-crawl-at-full-scale.md),
  [2026-12-07 Deliverable 8, run configuration](notes/2026-12-07-run-configuration.md).
