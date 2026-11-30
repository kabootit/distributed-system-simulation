# Plan: Deliverable 4, the corpus generator (task B)

> **Status:** approved 2026-11-30; in progress on the branch `004-corpus-generator`
> ([delivery note](../notes/2026-11-30-corpus-generator.md)). Edited in place until pushed, per
> [working-together.md](../rules/working-together.md).

## Context

The [project plan](2026-11-30-project-plan.md#order-of-work), item 2, decides the corpus generator
(task B) as an ADR before any crawl logic: a synthetic website.com of about a billion assets, every
asset a pure function of (seed, asset id), with the mess the plan lists and a ground-truth label on
every URL, and full-scale statistics checked by sampling about 10 million ids, with an exact pass on
request. The [design doc](../design.md#decisions-at-a-glance) shows "Corpus generator" as open, for
the task B ADR. The crawler, every run report's statistics and the round-trip check all read this
generator.

### Decisions made (2026-11-30)

- **Metadata, links and a statistics check now; page bytes later.** Every asset's URL, kind, size,
  content key, response and out-links, and every URL's ground-truth class, come from the generator
  now. Real HTML, with links in `srcset`, CSS `url()`, `<link>` and `<base>`, arrives with the
  crawler, its only consumer ([minimal-surface.md](../rules/minimal-surface.md)).
- **A tree backbone plus skewed cross-links.** Pages form a wide tree from the seed, so every
  non-orphan asset is reachable by construction; extra cross-links choose targets log-uniformly over
  ids, so a few pages and assets draw most inbound links.
- Branch `004-corpus-generator`, from `main` at `5f747f0`.
- **In review: only the content the mirror keeps.** The site holds pages, images, documents, audio
  and video, the project plan's list, with no stylesheets, scripts or icons; the small files come
  from wider size spreads on pages and images.

## Deliverables

The files this deliverable adds or changes:

| Path | What |
| --- | --- |
| `docs/adr/0003-corpus-generator.md` | the decision, with the measured statistics |
| `src/corpus/hash.ts` | the counter-based hash of (seed, id, salt) |
| `src/corpus/layout.ts` | the id layout: page, resource and orphan ranges, children, owner, parent, depth |
| `src/corpus/assets.ts` | an asset's kind, content id, size, content type and canonical URL |
| `src/corpus/links.ts` | a page's out-links, each with its URL class |
| `src/corpus/server.ts` | `respond(url)`: the answer to any URL the generator emits |
| `src/corpus/stats.ts` | sampled statistics against their targets |
| `src/corpus/types/*.ts` | the types those modules declare |
| `src/tasks/corpus_stats.ts` | `deno task corpus:stats`, with an opt-in exact pass |
| `test/corpus/*_test.ts` | determinism, ranges, layout, a breadth-first crawl through `respond`, traps, URL classes, shares |
| `docs/design.md`, `docs/plans/2026-11-30-project-plan.md` | the decided row and corpus bullet; the corpus defaults |
| `docs/notes/2026-11-30-corpus-generator.md` | the delivery note |
| `docs/README.md`, `docs/architecture.md`, `CLAUDE.md`, `README.md`, `TODO.md` | Terms, `src/corpus/`, the task, status, ticked items |

## The decision

ADR-0003 decides:

- **Pure function of (seed, id), counter-based.** A stateless 32-bit hash of (seed, id, salt), with
  one salt per property, so any property of any asset costs a few integer operations, in any order,
  with nothing stored.
- **An id layout that computes structure.** Pages take ids `[0, P)`, other assets `[P, R)` and
  orphans `[R, N)`, with `N = assetCount` and `R = N × (1 - orphanShare)`. Page 0 is the seed. Page
  `p` links to child pages `b·p + 1` to `b·p + b`, owns a contiguous slice of `[P, R)`, and has the
  parent `⌊(p - 1) / b⌋`. Orphans get no inbound link.
- **Cross-links,** drawn log-uniformly over `[0, R)`, so low ids collect most inbound links.
- **Kinds and sizes:** only the content the mirror keeps (pages, images, documents, audio and
  video), each with a lognormal size clamped to `[fileSizeMin, fileSizeMax]`, the mix keeping the
  corpus under `corpusSizeMax`; wide spreads on pages and images carry the small files.
- **Duplicate content:** a share `duplicateContentShare` of assets take a popular content id, so the
  same bytes appear at many URLs; size and kind follow the content id, so duplicates agree. Content
  keys are integers unique by construction, standing for SHA-256 of virtual bytes.
- **Mess as shares of each page's out-links:** external and non-web links, dynamic endpoints and
  traps, broken responses and redirects, noisy variants of real assets; and a share of assets whose
  content type does not match their extension.
- **Ground truth:** every emitted URL carries its class and, for variants and redirects, the
  canonical asset it stands for.
- **`respond(url)`:** status, headers, size, content key and out-links for an asset; the right
  status for the mess; for a trap, a page whose links lead to more trap pages without end.
- **Defaults** for every corpus run variable the plan marks "ADR", plus the structure parameters,
  each labeled unvalidated.

## Verification

- `deno task lint` passes with the new tests; deliberate faults in the hash, the layout and the
  shares each turn a test red.
- `deno task corpus:stats` at the target scale: total size under 100 TB, sizes within
  [40 B, 100 MB], each share within a stated tolerance of its target, orphans exact. The ADR quotes
  the table, the sample size and the rate. The exact pass runs only on request.
- To check by hand: the defaults and the mess mix read as a plausible large site, and the design
  doc's changes read clearly.

## Order of work

0. Create `004-corpus-generator` from `main`.
1. Save this plan; link it; update `TODO.md`.
2. Build the generator and its tests until `deno task lint` passes.
3. Run `deno task corpus:stats`; tune the kind mix and medians until the statistics meet their
   targets; record the results.
4. Write ADR-0003; update the design doc, the project plan's run variables, the docs index,
   architecture, `CLAUDE.md` and README.
5. Run `deno task lint`, then the `docs-review` and `security-audit` skills; fix what they find.
6. Write the delivery note.
7. Stop and report what to check by hand.
8. On request: commit on `004-corpus-generator`, fast-forward `main`, push both; then a closing
   commit after the check on GitHub.
