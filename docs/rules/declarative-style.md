# Declarative style

**Write Deno code as a description of its result, not as the steps that build it: `filter` and `map`
instead of a loop that pushes into an array, a table instead of the same statement repeated, and a
small generator where the code can only find values one at a time.**

**Why:** a loop that keeps a cursor, a result array and a `break` makes the reader run it to learn
what it finds, and every piece of state is a place for an edge case to hide. In an earlier
project, each declarative rewrite exposed a bug the loop had hidden: an untrusted entry
count, and a read past the end of a buffer.

## How to apply

- **Transform, do not accumulate.** Reach for `map`, `filter`, `flatMap`, `find`, `some`, `every`,
  `Array.from({ length }, …)` and `Map.groupBy` before a `for` loop that pushes into an array or
  fills a map.
- **A sequence the code must produce step by step** (a native search such as `indexOf`, a linked
  structure, a stream, an event queue) is a small generator whose only job is to yield, and the rest
  is iterator helpers on it: `.filter(…).map(…).toArray()`. Keep the generator generic; one that grows
  conditions about what counts as a match is the old loop under another name.
- **Repeated statements with different parameters are data:** a table of rows and one generic step.
  A case that needs its own logic stays code beside the table, with a comment saying why.
- **Parse, then interpret:** classify input into a typed value first, then act on the value.
- **No recursion for a sequence of unknown length.** JavaScript does not eliminate tail calls, so it
  overflows the stack on a large input; a generator is the lazy sequence.
- **A loop stays when it is clearer or faster:** an early exit that depends on state built along the
  way, a walk whose work list grows as it goes, or a hot path where a measurement shows the
  difference. The simulation's inner loops over typed arrays for 100,000 nodes are the expected case.
  Say why in a comment.
- **New and changed code.** Do not rewrite working code for style alone; a function takes this
  shape when it next changes for another reason.
- **Judgment, not lint:** `deno lint` has no rule for this, so code review checks it.

Related: [return-types.md](return-types.md), [minimal-surface.md](minimal-surface.md).
