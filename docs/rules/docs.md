# Docs, ADRs, plans and delivery notes

**All documentation is markdown in `docs/`, reachable from [docs/README.md](../README.md). Every docs
change runs `deno task lint:docs` first and then the `docs-review` skill.**

**Why:** each unit of work documents itself in one place, in step with the code, and the linter decides
everything decidable so review time goes to what it cannot catch (a stale example, a table that omits
half its subject, a verification section that implies the tests exercised more than they did).

## How to apply

- **Page types** and their templates are in the `docs-review` skill's `references/page-types.md`: guide,
  ADR, plan, delivery note, manual test, rule.
- **Fix only findings on the pages the change touches.**
- **Diagrams** are Mermaid fences: rendered and looked at before committing (VS Code preview or GitHub),
  vertical layouts, quoted labels, no braces in labels.
- **Reference docs change with their source**, in the same change: the design doc with the component it
  describes, `docs/requirements.md` with `deno task doctor`, `docs/architecture.md` with the `src/`
  layout.

## ADRs

- **Location:** `docs/adr/NNNN-slug.md`, numbered monotonically from 0001, each linked from
  [docs/adr/README.md](../adr/README.md). Start from `0000-template.md`.
- **Format:** frontmatter `type: ADR`, `id`, `title`, `description`, `status`
  (`proposed`, `active`, `superseded`, `retired`), `date`, and `superseded_by` when superseded. Then the H1
  `# ADR-NNNN: Title`, a status line, and sections References, Context, Decision, Options considered,
  Consequences.
- **Editing:** before a push, rewrite in place and keep no history. After a push, fold in follow-on work
  that completes the same decision; supersede only for a real reversal.

## Plans

Work starts in plan mode. Save an approved plan as `docs/plans/YYYY-MM-DD-topic.md` with the H1
`# Plan: …`, and edit it in place until pushed. It holds Context with "Decisions made (date)",
Deliverables, the design, Verification, and an order of work that ends with asking before any commit or
remote change.

## Delivery notes

After each discrete effort (each step or phase), write `docs/notes/YYYY-MM-DD-<topic>.md` (dated like
plans, so the folder sorts by time; `lint:docs` checks the name) with frontmatter
`title` and `description`: a lede linking the ADR and the plan, then the sections "Status" (a
piece-by-piece table), "Plan summary", "What shipped", "Gotchas worth remembering", "Verification"
(what ran, with counts, and a numbered "still to check by hand" list, which links the manual test when
there is one) and "Follow-ups". It never claims more verification than happened.

## Learnings

When a change teaches something worth keeping beyond the change itself (a refactor that shows a better
pattern, a technique that worked), write `docs/learnings/YYYY-MM-DD-<topic>.md` (dated, so the folder
sorts by time; `lint:docs` checks the name) with frontmatter `title` and `description`: the job the
code does, the code before and after, why the change is better, and where the pattern stops paying.
It quotes real code from the repository, and never claims a benefit the change did not show. The
folder appears with the first learning.

## Manual tests

Write up a manual test longer than a few steps in `docs/manual-tests/<slug>.md` and link it from
[docs/manual-tests/README.md](../manual-tests/README.md). It is undated, because the tester runs it
again after fixes. Frontmatter `type: manual-test`, `title`, `description` and `duration`; the H1
`# Manual test: <title>`; then Before you start, Steps (each with how long it takes and what it shows),
What to watch for, Pass criteria (what output decides the result, and where to read it), and Runs, a
table that gains a row per execution: date, commit, result and the delivery note holding the evidence.
A page always describes the current code: a change to its steps or pass criteria updates it in the same
commit and adds a row to its Changes to this test table, and no change ever edits a Runs row
([docs/manual-tests/README.md](../manual-tests/README.md#when-a-test-changes)). `lint:docs` checks the
name, frontmatter, heading, sections and registration.

Related: [writing-style.md](writing-style.md), [working-together.md](working-together.md).
