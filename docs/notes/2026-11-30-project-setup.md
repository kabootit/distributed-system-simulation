---
title: "Deliverable 1, project setup: Delivery Notes"
description: "The repository scaffold adapted from the LLM project template: eleven rules, two skills, the ADR template and ADR-0001, the project plan, the docs and security linters with probes, the doctor, and the committed Claude Code settings. No simulation code."
---

# Deliverable 1, project setup: Delivery Notes

> Delivery record for Deliverable 1 of the [project plan](../plans/2026-11-30-project-plan.md#deliverable-1-project-setup).
> [ADR-0001](../adr/0001-project-conventions.md) records why the conventions take this shape.

## Status

**Built, lint passing, checked by hand, committed on the branch `001-project-setup`; not yet
pushed.** `main` moves to the same commit after review, and the GitHub repo and the push wait for
explicit requests (plan step 8).

| Piece | State |
| --- | --- |
| Root files: README, LICENSE, CLAUDE.md, AGENTS.md, TODO, `.gitignore`, `.markdownlint.jsonc`, `deno.json` | Done |
| `.claude/settings.json` deny and ask lists | Done; `lint:security` checks the entries; behavior in a session started here checked by hand |
| Eleven rules in `docs/rules/` | Done, each "why" rewritten for a simulation |
| Skills `docs-review` and `security-audit` | Done; applied by hand for this delivery (below) |
| Docs index, Terms, requirements, architecture, manual-tests index | Done |
| ADR index, template, ADR-0001 | Done |
| Plan copy in `docs/plans/` | Done, in the template's plan format |
| `lint:docs`, `lint:security`, `doctor`, runner, tests | Done; every lint rule has a failing probe |
| Simulation code | None, by design |

## Plan summary

Deliverable 1 sets up the project's working model before any design or code: the rules an LLM
works under, the skills it runs, the docs discipline, and the mechanical checks that enforce what
they can, all adapted from the LLM project template with everything specific to an earlier project's subject
removed. The repository stays local until a commit and the GitHub repo receive explicit requests.

## What shipped

### Repository root

The top-level files and what each is for:

| File | Purpose |
| --- | --- |
| `README.md` | What the simulation is, status, quick start, attributions, license |
| `CLAUDE.md`, `AGENTS.md` | Agent index ("Always" one-liners, "Read before" table, skills, tasks, layout) and a short pointer to it |
| `TODO.md` | Every task the plan lists, as checkboxes ticked when done: Deliverable 1's steps, the design doc, the decisions, the additional tech, the build, tooling, and what remains untested |
| `.claude/settings.json` | Denies brew install and upgrade, npm, npx, pip, Python, curl and wget; asks before `git add`, `git commit`, `git push`, remote changes and `gh repo create` |
| `deno.json` | Tasks `check`, `test`, `doctor`, `lint`, `lint:docs`, `lint:security`; strict TypeScript; fmt at 100 columns; three extra lint rules; frozen lock |
| `.gitignore` | `/build/`, `/runs/`, `.claude/settings.local.json`, `.DS_Store` |
| `.markdownlint.jsonc`, `LICENSE.md` | As the template; MIT, copyright "distributed-system-simulation contributors" |

### Docs

The documentation added in `docs/`:

| Path | Content |
| --- | --- |
| `docs/README.md` | Index and Terms table; every page reachable from here |
| `docs/requirements.md` | Deno 2.9.8 or later, macOS on Apple Silicon; what `doctor` checks |
| `docs/architecture.md` | Code organization and the structure rules |
| `docs/rules/*.md` | The eleven rules; security-first gains no network and writes only to `runs/`, verify-derived-values gains technique and validation per number, toolchain gains the process for additional libraries |
| `docs/adr/` | Index, template, ADR-0001 (project conventions) |
| `docs/plans/2026-11-30-project-plan.md` | The approved plan, restated in the template's plan format, home paths removed, outside sources as footnotes |
| `docs/manual-tests/README.md` | How a manual test runs; no tests yet |

### Code and tests

The Deno sources and their tests:

| Path | Content |
| --- | --- |
| `src/shared/task.ts` | `runTask()`: checks the Deno version, runs a task, exits with its code; the exit and the version are parameters, so a test can drive it |
| `src/shared/deno_version.ts` | `MIN_DENO = "2.9.8"` and `denoVersionProblem()` |
| `src/shared/repo_files.ts` | Repo walker shared by both linters and the structure test; skips `.git`, `build`, `runs` |
| `src/lint/docs.ts` | ADR format, sequence and registration; plan, note and learning naming; manual-test shape; reachability; dead links and anchors; fence languages; em dashes; passive voice; personal information |
| `src/lint/security.ts` | Import allowlist and import map, scoped permissions, runnable binaries by path, required deny and ask entries, AI attribution lines, home paths in code, test location |
| `src/setup/doctor.ts` | The Deno and platform checks, over a `Machine` value so tests can describe other machines |
| `src/tasks/` | `doctor.ts`, `lint_docs.ts`, `lint_security.ts`, each `await runTask(main)` |
| `test/` | `structure_test.ts`, and one test file per module under `src/lint/`, `src/setup/` and `src/shared/` |

### Skills

- `.claude/skills/docs-review/`: linter first, the five passes, severity scale, page-type templates.
- `.claude/skills/security-audit/`: the judgment half, rewritten for a simulation: permissions, no
  network, writes only to `runs/`, imports and the lockfile, configuration input, publishing.

## Gotchas worth remembering

- **A frozen lock with no lockfile works.** With no remote imports, Deno 2.9.8 runs `deno test` under
  `"lock": { "frozen": true }` without a `deno.lock` and creates none (tested in the scratchpad before
  relying on it). The lockfile appears with the first remote import.
- **The doctor needs no permissions.** `Deno.build` and `Deno.version` need none, so the template's
  injectable `System` (commands, files) shrank to a three-field `Machine`.
- **The passive-voice check reads quotes one line at a time.** A quoted example split across a line
  break counts as prose; keep a quoted passive example on one line (`docs/rules/writing-style.md`
  hit this).
- **Skills created in a session do not load in that session.** The Skill tool lists skills from
  session start, so this delivery applied `docs-review` and `security-audit` by reading their
  `SKILL.md` and following the steps.
- **The editor's prose checker** reports spelling and style hints (MB, ADR, Oxford commas) as
  information only; they are not findings of the project's linters.

## Verification

Commands run on 2026-11-30, Deno 2.9.8 on an M1 Max:

- `deno task lint`: fmt check (16 files), `deno lint` (16 files), type-check, 45 tests (45 passed),
  `lint:docs` with no findings, `lint:security` with no findings.
- `deno task doctor`: both checks met (Deno 2.9.8, `darwin aarch64`), exit 0.
- **Each lint probe showed its rule failing:** an em dash, a passive form (plain, split across lines,
  contracted, in a quoted frontmatter value), a home path, an email address, a missing or unknown
  fence language, a dead link, a dead anchor, an unlisted ADR, a broken ADR sequence, bad ADR
  frontmatter, heading and name, a misnamed note, learning and plan, a manual test's name,
  frontmatter, heading, sections and registration, an unreachable page, `-A`, unscoped flags, a
  binary by name, an import map, an npm import, a missing deny and ask entry, an AI attribution
  trailer and footer, a home path in code, and a test outside `test/`.
- **Structure tests shown failing:** four of the five went red against temporary files (a loose
  `src/loose.ts` calling `Deno.exit`, a `src/tasks/bare.ts` without `runTask`, and a
  `test/orphan/nothing_test.ts` with no source), then passed again after their removal. The
  fifth, every `deno run` task pointing at `src/tasks/`, reads `deno.json` and did not get a failing
  run.
- **docs-review, by hand:** the five passes over every new page; one friction finding, three rules
  naming the template awkwardly, fixed. No diagrams yet, so nothing to render.
- **security-audit, by hand:** permissions (`test` and the lint tasks hold `--allow-read=.` only,
  `doctor` holds none), no network grant, no writes, no remote imports, no attribution or home paths.
  One latent finding, fixed: nothing ignored `.claude/settings.local.json`, Claude Code's per-machine
  approvals, so a broad `git add` would have published it.

Checked by hand (2026-11-30), all passed:

1. The README and `CLAUDE.md` read correctly for a newcomer to the repo.
2. The docs render in VS Code's preview: tables, footnotes in the plan, and every link from
   `docs/README.md`.
3. In a Claude Code session started in this folder, `.claude/settings.json` takes effect: `curl`
   refuses, and `git commit` prompts.

Still to check by hand: nothing for this deliverable.

## Follow-ups

- Plan step 7's second half: point `main` at the `001-project-setup` commit after review.
- Plan step 8: the GitHub repo and the push of both branches, each on request.
- Add mechanical checks when the first simulation task arrives: no simulation task holds
  `--allow-net`, and its `--allow-write` names `runs` only. The rules state both; only the audit
  checks them today.
- Deliverable 2, the design doc ([TODO.md](../../TODO.md)).
