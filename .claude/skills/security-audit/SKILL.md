---
name: security-audit
description: Run a security audit of distributed-system-simulation. Use before publishing or pushing, and after any change to deno.json permissions, imports or deno.lock, .claude/settings.json, anything that writes files, or anything that executes a binary.
---

# Security audit

The standing rule is in [docs/rules/security-first.md](../../../docs/rules/security-first.md): the
project must not compromise the machine it runs on. `deno task lint:security` enforces the mechanical
invariants; this is the half that needs judgment. Adapted from the LLM project template's audit procedure.

## Step 1: mechanical checks

```sh
deno task lint
```

This includes `lint:security`:

- the import allowlist and the absence of an import map;
- scoped permissions on every task, and runnable binaries named by path;
- no network grant on any task, and write grants only to `runs` or `build`;
- the Claude Code deny and ask lists;
- AI attribution lines;
- home paths in code;
- test location.

Fix any failure first. **Passing is necessary, not sufficient**: every check is a pattern, and patterns
only catch what someone already thought of. When adding a check, make it fail on purpose once, then
restore.

## Step 2: judgment checks

### Permissions

- Read every task in `deno.json`. Does each grant only what the task needs? A task that only reads the
  repo holds `--allow-read=.` and nothing more; `doctor` holds nothing.
- Does any `--allow-read` or `--allow-write` reach outside the repo, or name a home directory?

### No network in the simulation

- No simulation task holds `--allow-net`, and no code opens a socket or calls `fetch`. website.com is
  synthetic; the simulated network is a model inside the process.
- A task that needs the network for another reason (none so far) names its hosts, and its ADR says
  why.

### Writes only to the run-output folder

- Every simulation task writes under `runs/` and nowhere else (`--allow-write=runs`).
- A run folder's name comes from the time and a checked run name. Try a run name with `..`, `/` or an
  absolute path: the task must refuse it before writing anything.
- Reports and results hold no home paths, user names or machine identifiers beyond what the run's
  cost section needs (wall time, peak memory).

### Imports and the lockfile

- Every remote import has a pinned major version and an entry in the committed, frozen `deno.lock`.
- A new library has its ADR (license, maturity, alternatives), a row in `docs/requirements.md`, and
  the go-ahead on record before its import landed.
- The license permits use here, and the README credits it.

### Configuration input

- An unknown variable, a value out of range, or a malformed config file fails before the run starts,
  naming the variable. Nothing in a config file runs as code.

### Before publishing

- Check history, not just the working tree, for home paths, emails and account ids.
- Confirm no AI attribution in any commit message.
- Confirm `runs/` and `build/` never reached a commit.

## Reporting

For each finding: what it is, why it matters, a concrete failure scenario, and the fix. Label findings
**confirmed** or **latent**. Zero findings is a valid result.

## Accepted risks

- The `.claude/settings.json` deny list matches command prefixes and is advisory; the written rules are
  the control.
- A full-scale run can use most of the machine's memory for a long time; it starts only on request,
  with its estimate printed first ([working-together.md](../../../docs/rules/working-together.md)).
