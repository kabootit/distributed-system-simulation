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

## Deno modules

None yet. The project imports only its own files and `node:assert/strict`, a Deno built-in, so it
downloads nothing and has no `deno.lock` yet. Zod 4 (`jsr:@zod/zod@4`) arrives with the first data
shape, after asking; Deno then fetches it from `jsr.io` into its own cache, and `deno.lock`
(committed, frozen) holds its hash, so a download that differs fails. Each later library arrives
through the process in [toolchain.md](rules/toolchain.md#additional-tech-and-algorithms) and gains a
row here.

## What testing has verified

- **This development machine** (2026-11-30, an M1 Max): `deno task doctor` reports every check as
  met, with Deno 2.9.8.
- **A clean machine** (no Deno) is **untested**; see [TODO.md](../TODO.md).
