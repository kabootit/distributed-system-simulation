# Git

**Run `git add`, `git commit` or `git push` only when explicitly asked, and show the commit message
first. Never add AI attribution.**

**Why:** the repo is public, and a push publishes everything it carries. A commit message is part of
the record, so a reader reviews it before it lands. Outside write-ups follow the project deliverable
by deliverable, so each deliverable keeps a branch of its own that never changes once pushed.

## How to apply

- **Only on request.** After a change, stop. "Commit this" is a request to commit, not to push: push
  waits for its own explicit request, asked immediately before, every time.
- **Remote changes need a go-ahead.** Creating the GitHub repo, adding or changing a remote, or anything
  else that leaves the machine waits for an explicit yes. The committed `.claude/settings.json` backs
  this up: `git add`, `git commit`, `git push`, remote changes and `gh repo create` are on its ask list,
  so each one prompts. It is advisory, and this rule is the control. Before a commit that changes that
  file, compare it with the
  [required entries](security-first.md#required-settings-entries).
- **Show the message first**, for every commit, including `--amend`.
- **Real messages:** concise (one line is fine), about what changed and why. No empty messages.
- **No AI attribution** in commits, code or docs: no `Co-Authored-By` trailer, no "generated with"
  footer, no tool-credit line. `lint:security` checks files for these lines.
- **One branch per deliverable, kept forever.** Each deliverable in the plan's order of work gets a
  branch named `NNN-<slug>`: a three-digit sequence number in delivery order, then a short
  lowercase name with hyphens (`001-project-setup`, `002-design-doc`). The branch starts from `main`,
  and the deliverable's commits land on it. After review, `main` fast-forwards to the branch
  (`git merge --ff-only`), and both push, each on its own request.
- **Never rewrite or delete a pushed deliverable branch**, locally or on the remote: no
  `git branch -D`, no `git push --delete`, no rebase, no force-push. Each branch is the public record
  of its step, and write-ups about the project link to it. A fix found later lands on the next
  deliverable's branch. Deleting a remote branch takes a `git push`, which the ask list already
  prompts for.
- **Commit at logical boundaries**, not per edit. While a change is still in progress and
  unpushed, amend the in-progress commit rather than stacking near-duplicates.

Related: [working-together.md](working-together.md), [writing-style.md](writing-style.md).
