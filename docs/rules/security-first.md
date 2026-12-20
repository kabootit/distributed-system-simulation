# Security first

**This project must not compromise the machine it runs on. Default-deny everywhere: scoped Deno
permissions, no network in the simulation, writes only to the run-output folder, and nothing
installed without asking.**

**Why:** the simulation runs on a personal machine, takes its inputs from configuration files and
command-line overrides, writes reports to disk, and will pull in libraries as it grows. Each of those
is a path to harm if it grows a convenience grant: a task with `-A` can read and send anything, a
report path built from a run name can escape its folder, and an unpinned dependency can change under
a lockfile nobody reads.

## How to apply

- **Scoped Deno permissions.** Every `--allow-*` flag names its paths, hosts or binaries
  (`--allow-read=.`, `--allow-write=runs`); never bare, never `-A`. Name binaries by absolute path,
  in `--allow-run` and in code, so a directory earlier in `PATH` cannot stand in for them; the one
  other form is a binary this repo builds, named by its repo-relative path under `./build/`.
  `lint:security` checks every task.
- **No network in the simulation.** website.com is synthetic: the corpus generator produces it from a
  seed, and no task fetches it or anything else. No task holds `--allow-net`, not even for one host;
  `lint:security` checks this. The simulated network is a model inside the process, never a socket.
- **Writes only to the run-output folder.** A simulation task writes under `runs/` and nowhere else
  (`--allow-write=runs`), and a build step under `build/`; `lint:security` fails on any other write
  grant. A run's folder name comes from the time and a run name the code checks first, so no
  configuration value can point a write outside `runs/`.
- **Fail closed on input.** The run configuration schema rejects an unknown variable or an
  out-of-range value before the run starts, naming the variable, rather than guessing.
- **Install nothing without asking**, and pin what arrives: `deno.lock`, committed and frozen, holds
  each remote module's hash (see [toolchain.md](toolchain.md)).
- **Licensing.** An added library or adapted code must carry a license that permits its use here
  (MIT, Apache-2.0, BSD and similar), recorded in its ADR, with attribution in the README. A project
  with no license serves as a reference only: no code, data or generated output from it.
- **Say when something is advisory.** The committed deny list in `.claude/settings.json` matches command
  prefixes and is a backstop, not a sandbox; the written rules are the control.
- **Keep every [required settings entry](#required-settings-entries).** Before a commit that changes
  `.claude/settings.json`, and in every `security-audit`, compare the file with that list. A missing
  entry stops the commit. Dropping one on purpose needs an explicit yes and changes the list in the
  same commit. No linter reads `.claude/`, so this comparison is the only check.
- **Run the checks.** `deno task lint:security` after any change to code or tasks, and the
  `security-audit` skill for the judgment half: after a change to permissions or dependencies, and
  before publishing.

## Required settings entries

What `.claude/settings.json` must hold under `permissions`, each entry exactly as written here. The
file may hold more:

| List | Entries | Backs up |
| --- | --- | --- |
| `deny` | `Bash(brew install:*)`, `Bash(brew upgrade:*)`, `Bash(npm:*)`, `Bash(npx:*)`, `Bash(pip:*)`, `Bash(pip3:*)`, `Bash(python:*)`, `Bash(python3:*)` | nothing installed without asking, and Deno only ([toolchain.md](toolchain.md)) |
| `deny` | `Bash(curl:*)`, `Bash(wget:*)` | no downloads from the shell |
| `ask` | `Bash(git add:*)`, `Bash(git commit:*)`, `Bash(git push:*)`, `Bash(git remote add:*)`, `Bash(git remote set-url:*)`, `Bash(gh repo create:*)` | git only on request ([git.md](git.md)) |

Related: [toolchain.md](toolchain.md), [git.md](git.md).
