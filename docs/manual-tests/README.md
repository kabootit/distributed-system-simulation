# Manual tests

Tests a person runs by hand, step by step. Each one says what it proves, how long it takes, what to
do and for how long, what to watch for, and how to judge the result. Its **Runs** table records every
execution, with links to the delivery notes that hold the evidence. The pages are undated, because the
tester runs them again after every fix. `lint:docs` fails on a manual test that this page does not
link or that drops a section of the template (`docs-review` skill, `references/page-types.md`).

## How a run goes

Every manual test runs the same way, on the local working tree as it is, committed or not. A passed
run is the go-ahead for the next step, not an artifact to trace back later, so the Runs row records
what happened (the latest commit, and "local changes" when there were any) without claiming that git
can check the tested state out again:

1. **Run it.** Follow the page from Before you start to the end of Steps. Only the tester starts a
   long run.
2. **Stop early if something is wrong.** What to watch for lists what counts. Report what happened and
   at which step; a failed run is still a result.
3. **Report.** Say "done" (or what went wrong) when the run is over.
4. **Judge.** Read the output named in Pass criteria (usually a run's `report.md` under `runs/`)
   against its table.
5. **Draft the record.** A new row in the page's Runs table, and the delivery note for the step the
   run belongs to, with the evidence. Commit neither yet.
6. **Review, then commit.** The tester reviews both; commit them only on request. Record a failed run
   the same way, followed by the fix and a new run, each its own row; the fix need not reach a commit
   before the new run.

## When a test changes

A manual test page always describes how to run it against the current code, because the tester runs
it again after fixes. When a change alters what a test does or checks:

- **The same commit updates the page**: its steps or its Pass criteria, keeping the earlier values in
  the text where they still help a reader.
- **It adds a row to the page's Changes to this test table**, under Runs: the date, the commit, what
  changed, and the criteria that judged earlier runs. The table starts with the first change after
  the first run.
- **Nobody edits a Runs row.** Each one keeps its meaning through its delivery note, which quotes
  what that run reported, and through git, which keeps every version of the page.

## Index

The manual tests, each with what it shows:

| Test | Shows |
| --- | --- |
| [Run and compare](run-and-compare.md) | a run from a preset, a config file and overrides; its folder and report; a comparison of two runs; bad input refused before anything runs |
