# distributed-system-simulation

A local simulation of a distributed web archive on one machine: crawl a synthetic static site of about a
billion assets once, store it across a fleet of about 100,000 unreliable nodes with no central
storage, serve verified reads under churn, and redeploy the site from the nodes. Results must hold at
full scale, reached by proxy. The approved plan is
[docs/plans/2026-11-30-project-plan.md](docs/plans/2026-11-30-project-plan.md), and the system
design is [docs/design.md](docs/design.md), with each decision either open or linked to its ADR. The
simulation so far is its model (ADR-0002: the event loop, seeded randomness and fleet churn in
`src/sim/`), its corpus (ADR-0003: website.com as a pure function of seed and id, in
`src/corpus/`), how it reaches full scale (ADR-0004: full fidelity when the cost model says it
fits, otherwise a validated proxy, in `src/proxy/` and `src/analysis/cost.ts`), the crawl's
decisions with their spike (ADR-0005 the frontier, ADR-0006 coordination and the completion
signal, ADR-0007 the crawler's rules, in `src/crawl/`), and the crawl at full scale (ADR-0008:
links as ids, compact keys, and the crawl loop split across threads that meet between windows of
virtual time, inside two hard limits, 10 minutes and 16 GB for 10^9 assets), and a run with its
configuration and report (ADR-0009: one Zod schema of the run variables in `src/model/`, presets,
config files and `--set`, a folder per run under `runs/`, and compare, in `src/run/`).

## Always

- **Security first:** default-deny, scoped Deno flags, no network in the simulation, writes only to
  `runs/`. Before a commit that changes `.claude/settings.json`, compare it with the rule's
  required entries. [docs/rules/security-first.md](docs/rules/security-first.md)
- **Install nothing without asking.** [docs/requirements.md](docs/requirements.md) lists every
  requirement, and `deno task doctor` checks them. Every task requires Deno **2.9.8** or later and
  checks it first (`MIN_DENO` in `src/shared/deno_version.ts`). A library beyond the base stack
  needs a spike, an ADR and a go-ahead. [docs/rules/toolchain.md](docs/rules/toolchain.md)
- **Git only when asked:** `git add`, `commit` and `push` only on an explicit request; show the message
  first; **no AI attribution anywhere.** Creating the GitHub repo or changing a remote needs its own
  explicit yes. Each deliverable works on its own branch, `NNN-<slug>` in delivery order
  (`001-project-setup`), never deleted or rewritten once pushed. [docs/rules/git.md](docs/rules/git.md)
- **Make the change, say what to check, and wait.** A long or full-scale run starts only when asked,
  with its expected time and memory stated first. **No run takes more than 10 minutes or 16 GB:**
  never start one whose estimate passes that, whatever approved it earlier. Write manual tests longer than a few steps in
  `docs/manual-tests/`. [docs/rules/working-together.md](docs/rules/working-together.md)
- **Work visibly:** file changes through the Edit tool; analysis the docs cite becomes tested tooling
  (a `deno task`); name any other one-off script with its full path and purpose when it runs.
  [docs/rules/working-together.md](docs/rules/working-together.md)
- **Verify before stating:** check a derived value against an observable before reporting it as
  fact; every reported number names its technique and validation, or says "unvalidated".
  [docs/rules/verify-derived-values.md](docs/rules/verify-derived-values.md)
- **No em dashes, impersonal, active voice, plain and specific.**
  [docs/rules/writing-style.md](docs/rules/writing-style.md)
- **Smallest surface that does the job.** [docs/rules/minimal-surface.md](docs/rules/minimal-surface.md)
- **Every function states its return type, and nothing is `any`;** `deno task lint` enforces it.
  [docs/rules/return-types.md](docs/rules/return-types.md)
- **Types apart from code:** every `type` and `interface` in a `types/` file named after its module,
  imported with `import type`; closed sets as literal types; outside data typed at one boundary.
  [docs/rules/types.md](docs/rules/types.md)
- **Declarative Deno code:** expressions over accumulating loops, data over repeated statements, a
  small generator plus iterator helpers for a stepwise sequence; a measured hot loop may stay a loop.
  [docs/rules/declarative-style.md](docs/rules/declarative-style.md)

## Read before

The rules by subject, and when each one applies:

| File | Read before |
| --- | --- |
| [docs/rules/docs.md](docs/rules/docs.md) | writing or editing any doc, ADR, plan, delivery note or manual test |
| [docs/rules/tests.md](docs/rules/tests.md) | adding or moving a test |
| [docs/rules/toolchain.md](docs/rules/toolchain.md) | adding a tool, task, import, library or language |
| [docs/rules/security-first.md](docs/rules/security-first.md) | touching `deno.json` permissions, `.claude/settings.json`, anything that writes files, or anything that executes a binary |
| [docs/rules/verify-derived-values.md](docs/rules/verify-derived-values.md) | reporting any number from the simulation, or writing a report format |
| [docs/rules/declarative-style.md](docs/rules/declarative-style.md) | writing or changing Deno code |
| [docs/rules/types.md](docs/rules/types.md) | declaring or changing a type, interface, cast or data boundary |

## Skills

Procedures for the checks that need judgment, in `docs/skills/`. When one applies, read its
page and follow it step by step:

- `docs-review` ([docs/skills/docs-review.md](docs/skills/docs-review.md)): run on
  every docs change.
- `security-audit` ([docs/skills/security-audit.md](docs/skills/security-audit.md)):
  run after a change to permissions or dependencies, and before publishing.

## Tasks

The tasks available so far; more arrive with each step of the plan:

| task | what it does |
| --- | --- |
| `deno task doctor` | check every requirement in docs/requirements.md (Deno version, platform) |
| `deno task estimates` | print the closed-form estimates docs/design.md cites; paste a changed table into the doc, or the tests fail |
| `deno task measure:churn` | run fleet churn at the target scale with each downtime distribution and print throughput, memory and the offline share (ADR-0002); about 2 seconds |
| `deno task corpus:stats` | sample 10 million ids and 50,000 pages of the target-scale corpus and check every statistic against its target (ADR-0003); about 3 seconds. `--exact` streams every id, about 3 minutes, only when asked |
| `deno task measure:proxy` | the ADR-0004 spike: scan 10^9 chunks at three churn snapshots against sampling and exact analysis, then permanent loss by direct simulation and importance sampling; about 75 seconds, under 300 MB |
| `deno task measure:crawl` | the crawl spike (ADR-0005 to ADR-0008): score the crawler's rules against ground truth, then crawl 10^6 assets to the completion signal 22 times (six scenarios by URL text, then each batched one by ids in the one loop and in the windowed engine on 1 thread, 3 loop threads, and 3 loop and 5 fetch threads) and check what each must reproduce, then time the crawl's link work across the machine's cores; about 5 minutes, under 3 GB. It holds `--allow-read=src`, which worker threads need to load their modules. It refuses a run it expects to pass 10 minutes, which caps `--assets=` near 2,000,000 |
| `deno task crawl` | the crawl at full scale (ADR-0008): 10^9 assets on the target's fleet under default churn, on 3 loop threads and 5 fetch threads, with 1% of URLs also fetched by text; about 7.5 minutes and 14 GB, and it stops and fails past 10 minutes or 16 GB. Only when asked. `--assets=100000000` takes about 45 s and 4.3 GB. It holds `--allow-read=src` for its threads |
| `deno task run` | one run (ADR-0009): a preset (`--preset=target`, `quick` or `harsh-churn`; `quick` when the run names none), then `--config=configs/<file>.json`, then `--set name=value`; it prints its estimate, refuses a run it expects to pass 10 minutes or 16 GB, and writes `runs/<time>-<name>/` with `config.json`, `results.json` and `report.md`. `quick` takes a few seconds; `--preset=target` takes about 7.5 minutes and 14 GB, only when asked. It holds `--allow-read=src,configs --allow-write=runs` |
| `deno task compare <run> <run> ...` | two or more run folders side by side: the variables that differ, each metric with its change, the cost; writes `runs/<time>-compare/report.md`. It holds `--allow-read=runs --allow-write=runs` |
| `deno task cost` | print the cost model ADR-0004 cites (full-fidelity cost per measurement, what `auto` picks); paste a changed table into the ADR, or the tests fail |
| `deno task lint` | fmt check, lint, type-check, tests, `lint:docs`, `lint:security`. Run before every commit |
| `deno task lint:docs` | the mechanical docs rules |
| `deno task lint:security` | the mechanical security invariants |
| `deno task test` | the test suite in `test/` |
| `deno task check` | type-check |

## Layout

```text
src/             Deno, grouped by concern; no loose files (test/structure_test.ts)
  tasks/         one entry point per deno task: `await runTask(main)`; the only code that exits
  shared/        task.ts (the runner), deno_version.ts, repo_files.ts, deadline.ts
  model/         schemas.ts: the Zod schemas of the run configuration and the results (ADR-0009)
  run/           a run (ADR-0009): presets.ts, config.ts, run.ts, results.ts, report.ts, compare.ts
  lint/          docs.ts, security.ts
  setup/         doctor.ts
  analysis/      estimates.ts (closed-form estimates for docs/design.md), cost.ts (ADR-0004)
  sim/           the simulation (ADR-0002): random.ts, event_queue.ts, fleet.ts, network.ts,
                 window.ts, mailbox.ts
  corpus/        website.com (ADR-0003): hash.ts, layout.ts, assets.ts, links.ts, server.ts, stats.ts
  crawl/         the crawl (ADR-0005 to ADR-0007): canonical.ts, score.ts, frontier.ts,
                 coordination.ts, crawl.ts (the one-loop engine, the reference), scenarios.ts,
                 link_work.ts, link_worker.ts, cores.ts; and at full scale (ADR-0008): keys.ts,
                 key_set.ts, key_queue.ts, fetch_work.ts, shard_loop.ts, windowed.ts,
                 loop_worker.ts, fetch_ring.ts, fetch_ring_worker.ts, link_store.ts, stats.ts,
                 full_scale.ts
  proxy/         full scale by proxy (ADR-0004): availability.ts, loss.ts, validation.ts
  */types/       each module's types and interfaces, one file per module, named after it
test/            mirrors src/ (test/lint/docs_test.ts tests src/lint/docs.ts), plus structure_test.ts
docs/            rules, skills, ADRs, plans, delivery notes, manual tests; start at docs/README.md
.claude/         settings.json only: the committed deny and ask lists
configs/         config files for `deno task run`, the only folder it reads besides src/
runs/            simulation run output, one folder per run; gitignored
deno.lock        pins Zod, the one dependency; committed and frozen
```
