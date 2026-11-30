# Documentation

Everything written about this project lives here. Start with the plan, which states the problem and
the order of work; the rules apply to all work in the repo.

## Overview

- [Project plan](plans/2026-11-30-project-plan.md): the approved plan, with the problem the simulation
  answers, the target scale, the run variables, and the order of work.
- [Requirements](requirements.md): what to install first, and how `deno task doctor` checks it.
- [Architecture](architecture.md): how `src/` groups the code; diagrams arrive with the simulation.

## Terms

Words this project uses in its own sense, alphabetically. Pages use them without explaining them each
time; this table explains them. Terms join the table as the design introduces them.

| Term | Meaning |
| --- | --- |
| asset | One file of the site to mirror, at one canonical URL: a page, image, video, audio file or document |
| chunk | A fixed-size, content-addressed piece of a file; in the candidate design, the unit of placement, replication and repair |
| corpus | The synthetic website.com: every asset, link and URL a seeded generator defines, with each URL's ground-truth class |
| fleet | The roughly 100,000 simulated nodes, together the only storage and compute in the system |
| full-fidelity slice | A random set of nodes or shards, always including the busiest, that a run simulates message by message under its true full-scale load, while the rest runs as aggregate load |
| node | One simulated consumer device in the fleet: its free storage, whether it is online, and what it holds |
| run | One execution of the simulation with one resolved configuration and seed, writing a folder under `runs/` |
| scale proxy | A technique that produces a number valid at full scale without paying full-scale cost, such as virtual bytes or implicit state; each one needs a validation against full fidelity |
| shard | One part of a key space (URLs or content hashes) that a single owner serves at a time |
| unvalidated | Said of a number no check has confirmed yet; reports and notes carry the word until a validation passes ([rule](rules/verify-derived-values.md)) |
| virtual bytes | Sizes and hashes kept as numbers, so byte totals stay exact at 100 TB and 10 PB with no bytes stored |

## Decisions

- [ADR index](adr/README.md): every architecture decision record, in order.

## Rules

How work happens on this project. [CLAUDE.md](../CLAUDE.md) summarizes them.

| Rule | Covers |
| --- | --- |
| [working-together.md](rules/working-together.md) | checking by hand first, long runs only on request, pace, working visibly, editing in place before a push |
| [git.md](rules/git.md) | git only when asked, no AI attribution, one `NNN-<slug>` branch per deliverable, kept on the remote |
| [writing-style.md](rules/writing-style.md) | no em dashes, impersonal, active voice, plain, footnotes |
| [security-first.md](rules/security-first.md) | default-deny, scoped permissions, no network, writes only to `runs/`, licensing |
| [toolchain.md](rules/toolchain.md) | Deno only; install nothing without asking; Deno 2.9.8+; how a library beyond the base stack arrives |
| [minimal-surface.md](rules/minimal-surface.md) | the smallest surface that does the job |
| [return-types.md](rules/return-types.md) | a stated return type on every function, no `any`, enforced by `deno lint` |
| [declarative-style.md](rules/declarative-style.md) | expressions over accumulating loops, data over repeated statements, a small generator for a stepwise sequence |
| [verify-derived-values.md](rules/verify-derived-values.md) | every number names its technique and validation; "unvalidated" until checked |
| [tests.md](rules/tests.md) | tests in `test/` mirroring `src/`, probes for every check, fixed seeds |
| [docs.md](rules/docs.md) | page types, ADRs, plans, delivery notes, manual tests, diagrams |

## Manual tests

Manual tests run by hand, step by step, each with its record of runs:
[manual tests index](manual-tests/README.md).

## Plans and delivery notes

- Plans, named `YYYY-MM-DD-<topic>.md`:
  [2026-11-30 the project plan](plans/2026-11-30-project-plan.md).
- Delivery notes, named `YYYY-MM-DD-<topic>.md` so they sort by time:
  [2026-11-30 Deliverable 1, project setup](notes/2026-11-30-project-setup.md).
