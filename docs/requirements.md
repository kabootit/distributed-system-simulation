# Requirements

Everything needed to work on and run this project. Install these first, then run
`deno task doctor`, which checks each one and says what is missing. The project needs nothing else:
no Python, npm, Homebrew packages or databases.

## What to install

Each requirement, the version used in testing, how to get it, and how `doctor` checks it:

| Requirement | Version | How to install | Why | Doctor checks |
| --- | --- | --- | --- | --- |
| Deno | **2.9.8 or later** | the installer at deno.com, or `deno upgrade` | every task, script and test is a Deno program | the running version against `MIN_DENO`; a version below it fails, and every task checks this before it starts |
| macOS on Apple Silicon | tested on an M1 Max with 64 GB of RAM | none | the one platform tested; the resource budget in the [plan](plans/2026-11-30-project-plan.md#simulating-the-target-scale-by-proxy) assumes this machine | the running platform is `darwin aarch64`; any other platform warns as untested, and does not fail |

`deno task doctor` needs no permissions: it reads only what Deno reports about itself and the
machine.

## What a full-scale crawl needs

`deno task crawl` crawls 10^9 assets, and stops and fails past 10 minutes of wall time or 16 GB
of resident memory ([ADR-0008](adr/0008-crawl-at-full-scale.md#the-limits)). On the test machine
(8 performance and 2 efficiency cores) four runs took 431 to 444 s and 13.3 to 14.1 GB. Before
starting one:

- **Memory:** 16 GB free. The task prints its expected time and memory first.
- **Cores:** it starts 3 loop threads and 5 fetch threads, and each loop thread wants a core to
  itself. A machine with other cores wants its own layout: `--threads=` and `--fetch-threads=`.
  Any other machine is untested.
- **A smaller crawl:** `--assets=100000000` took 43 s and 4.3 GB.

## Deno modules

One so far. The project imports its own files, `node:assert/strict`, a Deno built-in, and Zod:

| Module | Version | License | Why | How it arrives |
| --- | --- | --- | --- | --- |
| Zod (`jsr:@zod/zod@4`) | 4.6.7, pinned in `deno.lock` | MIT | the schemas of the run configuration and the results ([ADR-0009](adr/0009-run-configuration-and-reports.md#zod)) | Deno fetches it from `jsr.io` into its own cache, the first time a task or test needs it |

The repo commits `deno.lock` and keeps it frozen: it holds the module's hash, so a download that
differs fails. No task holds a network grant; the download is Deno's own. Each later library arrives
through the process in [toolchain.md](rules/toolchain.md#additional-tech-and-algorithms) and gains a
row here.

## What testing has verified

- **This development machine** (2026-11-30, an M1 Max): `deno task doctor` reports every check as
  met, with Deno 2.9.8.
- **A clean machine** (no Deno) is **untested**; see [TODO.md](../TODO.md).
