---
title: "Deliverable 4, the corpus generator: Delivery Notes"
description: "ADR-0003 decides the corpus generator (task B): website.com as a pure function of (seed, asset id), with a counter-based hash, a computed id layout, labeled mess and a server for any URL it emits. The site holds only the content the mirror keeps: pages, images, documents, audio and video. A 10-million-id sample meets every target: about 86 TB, 40 B to 100 MB, every share within 5 standard errors, at about 5.2 million assets a second."
---

# Deliverable 4, the corpus generator: Delivery Notes

> Delivery record for Deliverable 4 of the [project plan](../plans/2026-11-30-project-plan.md#order-of-work),
> built to the [corpus generator plan](../plans/2026-11-30-corpus-generator.md).
> [ADR-0003](../adr/0003-corpus-generator.md) records the decision and the statistics behind it.

## Status

**Built, lint passing, checked by hand, committed and pushed** to the public GitHub repo, on the
branch `004-corpus-generator` (from `main` at `5f747f0`) and on `main`, which fast-forwards to it.

| Piece | State |
| --- | --- |
| ADR-0003, the corpus generator | Written, `active`; its defaults labeled unvalidated |
| `src/corpus/`: hash, layout, config, assets, links, server, stats | Done |
| `deno task corpus:stats` | Done; three runs at 10 million ids, every target met; the exact pass not run |
| Design doc, project plan run variables, docs index, architecture, `CLAUDE.md`, README, TODO | Updated |
| `docs-review` and `security-audit` skills | Run; three docs findings fixed, no security findings |

## Plan summary

Task B decides how website.com exists with nothing stored: every asset, link and URL from
(seed, asset id) on demand, with the mess a real site carries and a ground-truth label on every URL.
Two choices came from the user in plan mode: metadata, links and statistics now, with page bytes
left to the crawler; and a tree backbone with skewed cross-links. Two more came in review: the site
holds only the content the mirror keeps (pages, images, documents, audio and video), and wider size
spreads on pages and images carry the small files.

## What shipped

### Code and tests

The Deno sources and their tests:

| Path | Content |
| --- | --- |
| `src/corpus/hash.ts` | `mix32` (lowbias32), `hash32(seed, id, salt, slot)`, `unit`, `logUniform`, `normalFrom`, and `SALT`, one salt per property |
| `src/corpus/layout.ts` | `layoutOf`, `childrenOf`, `parentOf`, `resourcesOf`, `ownerOf` (integer quotient and remainder, exact at full scale), `depthOf` |
| `src/corpus/config.ts` | `DEFAULT_CORPUS`, ADR-0003's defaults, and `KINDS` |
| `src/corpus/assets.ts` | `createCorpus`, `kindOf` (from the asset's own id), `contentIdOf` (shared pools per kind), `sizeOf`, `assetAt`, `canonicalPath`, `canonicalUrl` |
| `src/corpus/links.ts` | `linksOf`: backbone, cross-links and mess links with their classes; `MESS_CLASSES`, `groupShares` |
| `src/corpus/server.ts` | `respond(url)` as a table of `ROUTES` |
| `src/corpus/stats.ts` | `corpusStats` (rows with 5-standard-error tolerances), `exactSizes`, `statsTable` |
| `src/corpus/types/` | `config.ts`, `hash.ts`, `layout.ts`, `assets.ts`, `links.ts`, `server.ts`, `stats.ts` |
| `src/tasks/corpus_stats.ts` | `deno task corpus:stats`, with `--sample=`, `--pages=` and `--exact`, and no permissions |
| `test/corpus/` | 30 tests over the hash, layout, assets, links, server and statistics, among them a full breadth-first crawl through `respond` |

### Docs

The documentation this deliverable adds or changes:

| Path | Content |
| --- | --- |
| `docs/adr/0003-corpus-generator.md` | The decision: randomness, id layout, kinds and sizes, duplicates, links and mess, ground truth and the server, page bytes, the statistics |
| `docs/design.md` | The "Corpus generator" row decided; the small-objects and simulation-limits rows and the corpus bullet updated |
| `docs/plans/2026-11-30-project-plan.md` | Corpus defaults from ADR-0003, and three new variables: `typeMismatchShare`, `pageFanout`, `crossLinksPerPage` |
| `docs/README.md` | Five Terms (backbone, content id, cross-link, trap, URL class); the plan and the note |

## Gotchas worth remembering

- **Kind from a duplicate's content id skews the mix.** The first design took kind and size from the
  content id; a log-uniform draw puts about 3% of duplicates on one id, so one unlucky video would
  have reshaped the corpus. Kind now follows the asset's own id, and duplicates draw from a shared
  pool of their own kind. Caught in review before any run.
- **Ratios pass 2^53 at full scale.** `p × (R - P)` reaches about 2 × 10^17, so the resource slices
  use integer quotient and remainder; a test checks `ownerOf` at full scale.
- **The minimum size was a clamp nothing reached.** With the first kind mix the smallest of a
  million samples was 275 B; the plan wants files from a few dozen bytes and names small objects a
  hard problem. A tiny-file kind (icons) fixed it at first. In review, the user dropped icons,
  stylesheets and scripts: the mirror keeps only the content that matters, the plan's own list. Wider
  spreads and lower medians on pages and images now bring the smallest to the 40-byte floor and
  7.0% of files under 1 KB, at 86 TB in all instead of 78 TB.
- **A fixed tolerance hides rare shares.** ±0.2% let a 0.15% video share pass at zero; tolerances
  are now 5 standard errors of each sampled share.
- **A quadratic test.** One test called `includes` on a 300,000-link array inside a filter and took
  8 of the suite's 10 seconds; grouping the links once brought the suite to 2 seconds.

## Verification

Commands run on 2026-11-30, Deno 2.9.8 on an M1 Max:

- `deno task lint`: fmt check (56 files), `deno lint`, type-check, 114 tests (114 passed),
  `lint:docs` with no findings, `lint:security` with no findings.
- `deno task corpus:stats`, three runs at 10,000,000 sampled ids and 50,000 sampled pages: identical
  measured values, every row meeting its target (the table in ADR-0003); 5.23 to 5.26 million assets
  a second; 2.6 seconds a run. These runs follow the review change to five kinds; three earlier runs
  with eight kinds also met every target, at 78.2 TB.
- **Not run:** the exact pass over all 10^9 ids (about 190 seconds at the measured rate), so the
  86.2 TB total remains a sampled estimate, with 86.8 TB as its upper bound at 2 standard errors.
- **Each kind of fault turned tests red:** five deliberate faults, each made with `sed` on a backup
  copy and restored afterwards:
  1. the hash ignoring its slot: 3 tests;
  2. `ownerOf` off by one: 2 tests;
  3. the mess count using the share directly instead of share / (1 - share): 2 tests;
  4. the server never answering `variant`: 1 test;
  5. a page skipping its last resource: 4 tests, the full crawl among them.
- **docs-review:** three findings, fixed: the statistics table used terms the ADR defines later
  (friction), "the same rows" across runs whose tolerance columns differed (polish), and lowbias32
  named without a source (friction, now a footnote).
- **security-audit:** no findings. The new task holds no permissions; nothing touches the network,
  writes files, runs a process, reads the environment or evaluates code; generated links name only
  website.com, its `cdn.` subdomain and `.example` domains, and stay strings for the in-process
  server; history holds no attribution, private email, `runs/`, `build/` or `.vscode/`.

Checked by hand (2026-11-30), all three passed, after the review change to five kinds:

1. The defaults and the mess mix read as a plausible large site.
2. The design doc's decided row and changed rows read clearly.
3. After the push, the ADR and the design doc read well on GitHub.

Still to check by hand: nothing for this deliverable.

## Follow-ups

- Task D, full scale by proxy, decides which technique produces each measurement; the corpus
  statistics give it the sampling pattern.
- The crawler's deliverable renders page bytes from `linksOf`, with links in `srcset`, CSS `url()`,
  `<link>` and `<base>`.
- Run the exact pass when a result depends on the exact total.
