# Minimal surface

**Build the smallest surface that does the job. Before adding an aid, name its consumer and what breaks
without it.**

**Why:** every extra function, file, option or dependency is something to keep correct as the
simulation grows. The Tranquil project cut nine pieces from one SDK after they shipped, and then a
whole command line, because each had a weak use case. This project's setup already left out a schema
module, a changelog and a learnings folder until something needs them.

## How to apply

- Name the consumer of an aid and what fails without it, before building it.
- If an existing primitive or a simpler rule covers it, don't build it.
- A file or folder appears with its first real content: `src/model/schemas.ts` with the first data
  shape, `CHANGELOG.md` with the first release, `docs/learnings/` with the first learning.
- When cutting something, record the removed piece and why under "Options considered" in the ADR, so the
  reasoning survives.
- A run variable, report field or task exists because a design goal or a measurement needs it, never
  by analogy with another tool.

Related: [docs.md](docs.md).
