---
type: ADR
id: "0001"
title: "Conventions from a template project, enforced in the repo; MIT and open source"
description: "The project adopts the LLM project template's conventions for working with an LLM (rules, skills, docs discipline, Deno stack), keeps them all in this repo, enforces the mechanical ones with lint:docs, lint:security and a committed Claude Code settings file, and publishes under MIT."
status: active
date: 2026-11-30
---

# ADR-0001: Conventions from a template project, enforced in the repo; MIT and open source

**Status:** Active · **Date:** 2026-11-30

## References

- [Project plan](../plans/2026-11-30-project-plan.md#working-model-and-tech-stack): the working model
  and tech stack this ADR puts in place.
- [Project setup delivery note](../notes/2026-11-30-project-setup.md): what the setup built.

## Context

The project builds a local simulation of a distributed web archive (the whole fleet, corpus and
network run in one process on one machine) with an LLM doing most of the writing and a human
reviewing, and publishes it as open source. That needs a working process before any
code: how plans start, when work stops for review, what counts as verified, and what the LLM may do
on its own (install, commit, push).

An LLM project template already had such a process, used through a full release of an earlier
project:

- rules in `docs/rules/` (rule, why, how to apply), summarized in `CLAUDE.md`;
- two Claude Code skills, `docs-review` and `security-audit`;
- ADR, plan, delivery-note and manual-test templates;
- a Deno-only, strict TypeScript stack with Zod for data shapes;
- `lint:docs` and `lint:security`, each rule with a failing probe;
- a committed `.claude/settings.json` deny and ask list.

Some of it concerned that earlier project's own subject, which does not apply here.

## Decision

**Adopt the template's conventions, rewritten for this project, with every rule, skill and template
in this repo. The mechanical rules run as `deno task lint`; the license is MIT, and the repo goes
public on GitHub.**

### What carries over

- **Rules:** the eleven rules (declarative style, docs, git, minimal surface, return types, security
  first, tests, toolchain, verify derived values, working together, writing style), each with its
  "why" rewritten for a simulation.
- **Skills:** `docs-review` as it stands; `security-audit` rewritten for a simulation (scoped
  permissions, no network, writes only to `runs/`, imports and lockfile, attribution, home paths).
- **Tooling:** the task runner and Deno version check, the repo walker, the docs linter, and the
  generic half of the security linter.

### What changes for this project

- **Dropped:** every check and rule about the earlier project's own subject, and the checks for
  pinned binary downloads, captured logs and loopback servers, which nothing here needs yet.
- **Added to security-first:** no network in the simulation (website.com is synthetic), and writes
  only to `runs/`.
- **Added to verify-derived-values:** every reported number names its technique and validation, and
  carries "unvalidated at full scale" until a validation passes.
- **Added to toolchain:** the process for a library beyond the base stack (spike, ADR, requirements
  entry, go-ahead), since the simulation will need more than the template stack.
- **Added to tests:** `test/structure_test.ts` also checks that every test mirrors a source file.
- **Changed in git:** one branch per deliverable, `NNN-<slug>` in delivery order, kept on the
  remote and never rewritten once pushed, in place of a single branch, so write-ups about the
  project can link each step.
- **Changed in layout (2026-12-14):** one instruction file for agents, `AGENTS.md`, with no
  `CLAUDE.md`; Claude Code reads `AGENTS.md` when no `CLAUDE.md` exists (version 2.1.277 and
  later). The skills' procedures live in `docs/skills/`, and `.claude/` holds `settings.json`
  only.

### Enforcement

- `deno task lint` runs fmt, lint, type-check, tests, `lint:docs` and `lint:security`.
- `.claude/settings.json` denies package managers, Python and curl or wget, and asks before
  `git add`, `git commit`, `git push`, remote changes and `gh repo create`. The deny list matches
  command prefixes, so it stays advisory; the written rules are the control.

## Options considered

- **Adopt and rewrite the template** (chosen): a process already tested through a full release,
  with the mechanical half already linted and probed.
- **Write fresh conventions:** not taken; it would rediscover the same rules at the cost of the
  mistakes that produced them.
- **Share the rules from a sibling repo:** not taken; an open-source reader who clones this repo
  would not have the sibling, and symlinks out of the repo break.
- **Copy the template's rules unchanged:** not taken; rules about another project's subject would
  mislead a reader here, and their checks would test nothing.
- **Apache-2.0 or GPL-3.0:** not taken; MIT matches the template and its sibling projects, and the
  candidate libraries so far (Apache-2.0, MIT) are compatible with it.

## Consequences

- A contributor sets up from `docs/requirements.md` and `deno task doctor` alone.
- Each new rule becomes a file in `docs/rules/`, linked from `docs/README.md` and `AGENTS.md`.
- Every library beyond the base stack costs a spike and an ADR before it arrives.
- Re-evaluate the deny list if it blocks a legitimate, approved operation; adjust the list rather than
  bypass it.
