# Working together

**Make the change, say what to check, and wait. Long simulation runs start only when asked.**

**Why:** a person checks new behavior by hand first, and a reviewer can only judge what the work
shows. A simulation at full scale can hold tens of gigabytes of memory and run for a long time, so a
run nobody asked for costs the machine and the reviewer's attention, and its numbers arrive without
the context to read them.

## How to apply

- **Manual checking first.** After a change, give the exact steps to check it, then stop. Write a
  check longer than a few steps as a manual test in `docs/manual-tests/` (see [docs.md](docs.md)) and
  link it, with its duration, instead of typing it into the conversation: the tester runs it again
  after every fix, and its Runs table keeps the record.
- **Long runs only on request.** A full-fidelity run at full scale is opt-in, prints its expected
  time and memory before it starts, and runs only when asked; the reply to the request states that
  estimate again.
- **No run takes more than 10 minutes or 16 GB on the test machine.** The limit is the user's,
  and it is hard: it holds for the crawl at full scale and for every measurement and validation
  run. A task prints its estimate first, does not start a run it expects to pass the limit, and
  stops one that reaches it. An approval given with a lower estimate does not cover a run whose
  estimate has since grown; the answer to a run that cannot fit is a smaller or different run.
- **Test tool behavior before designing on it.** When a design depends on how a library, Deno or the
  operating system behaves (whether a library accepts an injected clock, how fast a typed-array scan
  runs on this machine), test it first and record the result in the plan or a delivery note. Docs
  alone are not enough: an earlier project built a whole layout on an assumption that a five-minute
  test would have disproved.
- **Pace.** No testing loops: stop after two failed fixes, or about 20 minutes on one problem, and
  report the fixes tried.
- **Plans start in plan mode** and take shape there before any code changes. Save an approved plan in
  `docs/plans/` (see [docs.md](docs.md)).
- **Work visibly.** The chat shows the reviewer a summary of each tool call, so the way the work
  happens decides what the reviewer can see:
  - file changes go through the Edit tool, so each appears as a diff; use a script only for an edit
    too large or repetitive for it, and name it with its path when it runs;
  - analysis whose results the docs cite becomes tested project tooling, a `deno task`, so anyone can
    check a finding again after a change;
  - any other one-off script stays in the scratchpad, named with its full path and its purpose when it
    runs.
- **Edit in place before a push.** Rewrite anything not yet pushed (ADRs, docs, notes, plans) in place
  when a decision changes, with no amendment notes or dated changelog. A dropped approach appears,
  at most, in an ADR's "Options considered".

Related: [git.md](git.md), [docs.md](docs.md), [verify-derived-values.md](verify-derived-values.md).
