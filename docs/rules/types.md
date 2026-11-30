# Types

**Every value in this project's TypeScript has a real type: no `any`, anywhere, and no comment that switches the check
off. Types and interfaces live in their own files, apart from code.**

**Why:** `any` turns type checking off for everything it touches, so a wrong name, shape or argument
compiles and fails at run time instead. Typing the Tranquil projects' automation code found real bugs
the `any`s were hiding: grant names kept as bare strings in two parsers disagreed, a result that could
be a failure had a field read from it unchecked, and published declarations had drifted from the
code they described[^tranquil-types]. A simulation leans on shapes even more: run configurations,
results, events and node state all cross module boundaries, and a shape declared once, apart from
the code, is where a reader finds it and where drift shows.

## How to apply

Use the real type. When it is not obvious, reach for these:

| Instead of | Use |
| --- | --- |
| a value whose shape nobody knows yet | `unknown`, narrowed before use (`typeof`, `in`, a type guard) |
| "any function" | `(...args: never[]) => unknown` |
| "any array" of arguments | `unknown[]` |
| an object with optional extras | an intersection that declares them as optional: `Base & { extra?: unknown }` |
| a result type the caller names | a type parameter, defaulting to `unknown`, never `any` |
| JSON from outside (a file, a config, a reply) | a declared type, cast once where the data enters, with a comment saying whose contract it is |

- **Types and interfaces go in their own files, apart from code.** They are building blocks, not
  code. A `types/` folder beside the module holds them, one file per module, named after it:
  `src/analysis/types/estimates.ts` for `src/analysis/estimates.ts`. Code and tests import them with
  `import type`. A types file holds only `type` and `interface` declarations and the imports they
  need. It is plain `.ts`, not `.d.ts`: TypeScript treats a declaration file as a trusted
  description of code elsewhere, and checks commonly skip it.
- **A shape gets a name.** An object type written inline in a signature or a cast (`{ text: string;
  line: number }`) becomes a named type in the types file, and so does the shape of a top-level
  object constant: `INPUTS: EstimateInputs`, not an object literal left to inference. Tuples and
  the element types of arrays stay inline.
- **Closed sets of names are literal types, not `string`:** lint rule names, security check names,
  run variable names, units. One union or `as const` list, imported wherever code uses a name, so a
  typo fails `deno check`.
- **Shared names and settings have one source.** Declare a value two places agree on once, and
  import it. Where a copy is unavoidable, a test holds it to the source; never a second
  hand-written copy with nothing checking it.
- **Check another project's names against its declarations.** A list of Deno permission
  names `satisfies readonly Deno.PermissionName[]`, so a typo or a name Deno drops fails a check
  instead of quietly matching nothing.
- **A runtime check is a type guard.** When code already checks a value, write the check as a guard
  (`(x): x is Unit => …`) or narrow with `typeof` and `in`, so the type follows the check instead of
  a cast.
- **Untyped data gets its type at one boundary.** A config file, a JSON report or a library's reply enters
  typed in one place, through its Zod schema once `src/model/schemas.ts` exists
  ([toolchain.md](toolchain.md)); nothing downstream re-casts it.
- **Success and failure are a discriminated union** with literal `ok: true` / `ok: false` (write
  `ok: true as const` in an object literal so it does not widen to `boolean`). Narrow on `ok`
  before reading anything else.
- **State is one value, not a set of booleans.** What a thing is now (a node online or offline, a
  URL pending, leased or done) is a discriminated union; where a process is over time is one phase,
  moved by a typed transition table.
- **Prefer inference to casts** inside a function body, while every function still states its return
  type ([return-types.md](return-types.md)).
- **`as unknown as` is a last resort,** for a partial test double or a declared boundary, with a
  comment. Never to make an error go away.
- **Pin type contracts with compile-time tests** where a contract matters: a test file that only has
  to type-check, with `@ts-expect-error` on each line that must stay an error.

## Enforcement

- `deno task lint` runs `deno lint` with `no-explicit-any`, and `deno check` in strict mode.
- `lint:security` fails on any `deno-lint-ignore` comment for `no-explicit-any`: there are no inline
  exceptions.
- `test/structure_test.ts` fails on a `type` or `interface` declaration in a code file, on
  anything else in a types file, and on a top-level object constant with no stated type.
- Naming shapes, literal unions, guards and boundaries are judgment: code review checks them.

Related: [return-types.md](return-types.md), [declarative-style.md](declarative-style.md).

[^tranquil-types]: Types rule, Tranquil projects (tranquil-llm), <https://github.com/tranquillabs/tranquil-llm/blob/a4a6d52bfb95df1dee75b69ee56518cc6ef8e9d6/developers/rules/types.md>
