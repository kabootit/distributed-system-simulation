---
type: ADR
id: "0003"
title: "Corpus generator: a counter-based hash, a computed id layout, labeled mess"
description: "website.com is a pure function of (seed, asset id): a stateless hash per property, an id layout that computes the link tree and each page's resources, log-uniform cross-links and duplicates, mess links in configured shares with a ground-truth class on every URL, and a server that answers any URL the generator emits. The site holds only the content the mirror keeps: pages, images, documents, audio and video. A 10-million-id sample meets every target: about 86 TB in all, sizes from 40 B to 100 MB, every share within 5 standard errors."
status: active
date: 2026-11-30
---

# ADR-0003: Corpus generator: a counter-based hash, a computed id layout, labeled mess

**Status:** Active · **Date:** 2026-11-30

## References

- [Design doc, decisions at a glance](../design.md#decisions-at-a-glance): this ADR decides the
  "Corpus generator" row.
- [Project plan, corpus](../plans/2026-11-30-project-plan.md#corpus): the site, its mess and its
  ground truth; and the run variables whose defaults this ADR sets.
- [ADR-0002](0002-simulation-model.md): the simulation model; the statistics sample with its seeded
  `storage` stream.
- [Deliverable plan](../plans/2026-11-30-corpus-generator.md) and
  [delivery note](../notes/2026-11-30-corpus-generator.md).

## Context

The simulation needs a website of about a billion assets that exists with nothing stored: every
asset, link and URL must come from (seed, asset id) on demand, in any order. The plan lists the mess
a real large site carries (links not to follow, out-of-scope URLs, broken responses, noisy URLs,
links in odd places, orphans) and requires a ground-truth label on every URL, so a run can check
what the crawl kept, skipped, and should have kept. Its full-scale statistics must hold across the
whole id space, checked by sampling about 10 million ids.

The user made four choices. In plan mode: generate metadata, links and statistics now, leaving real
page bytes to the crawler that parses them; and give the link graph a tree backbone with skewed
cross-links. In review: the site holds only the content the mirror keeps, the plan's own list of
pages, images, documents, audio and video, with no stylesheets, scripts or icons; and the small
files come from wider size spreads on pages and images rather than from a separate tiny kind.

`deno task corpus:stats` measured the defaults below on an Apple M1 Max with Deno 2.9.8, sampling
10,000,000 ids and 50,000 pages uniformly over the target scale with seed 1. Three runs gave the
same measured values, and generation ran at 5.23 to 5.26 million assets a second.
"Reachable" assets exclude orphans; [The id layout](#the-id-layout) and
[Links and their mess](#links-and-their-mess) define the backbone and the link groups:

| Statistic | Target | Measured | Meets target |
| --- | --- | --- | --- |
| Smallest file | ≥ 40 B | 40 B | yes |
| Largest file | ≤ 100.0 MB | 100.0 MB | yes |
| Total corpus size (estimate, + 2 standard errors) | < 100.0 TB | 86.2 TB (≤ 86.8 TB) | yes |
| Pages, of reachable assets | 35.00% ± 0.076% | 35.02% | yes |
| Image, of reachable non-page assets | 93.23% ± 0.050% | 93.23% | yes |
| Document, of reachable non-page assets | 6.15% ± 0.047% | 6.16% | yes |
| Audio, of reachable non-page assets | 0.462% ± 0.013% | 0.459% | yes |
| Video, of reachable non-page assets | 0.154% ± 0.008% | 0.153% | yes |
| Duplicate content, of non-page assets | 15.00% ± 0.070% | 15.00% | yes |
| Orphans, of all assets | 1.00% ± 0.016% | 1.01% | yes |
| Type mismatches, of all assets | 0.100% ± 0.005% | 0.101% | yes |
| Out-links in group external | 30.00% ± 0.155% | 29.99% | yes |
| Out-links in group outOfScope | 5.00% ± 0.073% | 5.01% | yes |
| Out-links in group broken | 3.00% ± 0.058% | 3.01% | yes |
| Out-links in group noisy | 10.00% ± 0.101% | 9.98% | yes |
| Files under 1 KB, of all assets (the small-object load) | reported | 7.04% | yes |
| Mean out-links per page | reported | 44.0 | yes |
| Backbone depth (deepest page, exact) | reported | 7 | yes |

Each share's tolerance is 5 standard errors of the sampled proportion, so it scales with the share
and the sample size. The exact pass, `deno task corpus:stats --exact`, streams every id; at the
measured rate it would take about 190 seconds. It has not run, so the 86.2 TB total remains a
sampled estimate.

## Decision

**website.com is a pure function of (seed, asset id): a counter-based hash gives every property,
an id layout computes the link tree and each page's resources, and mess links appear in configured
shares, each URL labeled with its ground-truth class. A server function answers any URL the
generator emits.**

### Counter-based randomness

- `hash32(seed, id, salt, slot)` chains a 32-bit integer finalizer, lowbias32[^lowbias32], over
  its four inputs; each
  property has its own salt (`Salt`, a closed literal set), and `slot` tells apart several draws of
  one property, such as a page's tenth cross-link.
- With no stream to advance, any property of any asset costs a few integer operations, in any order.
  This differs from the fleet's sequential streams (ADR-0002) on purpose: the crawl asks for assets
  in an order the generator cannot know.

### The id layout

Structure comes from id arithmetic, never from storage. With `N = assetCount`, the reachable ids are
`R = ⌊N × (1 - orphanShare)⌋` and the pages `P = ⌊R × page share⌋`:

| Ids | What they are |
| --- | --- |
| `[0, P)` | pages; page 0 is the seed, served at `/` |
| `[P, R)` | every other reachable asset; each page owns a contiguous slice |
| `[R, N)` | orphans: assets nothing links to |

- Page `p` links to child pages `b·p + 1` to `b·p + b` (`pageFanout`, b = 20), so its parent is
  `⌊(p - 1) / b⌋`, and the deepest page sits 7 links from the seed.
- The resources split evenly over the pages by integer quotient and remainder, not by a ratio,
  because `p × (R - P)` passes 2^53 at full scale; `ownerOf` inverts the split exactly, which a test
  checks at full scale.
- The tree and the resource slices make every non-orphan asset reachable by construction, and a
  breadth-first crawl through the server at 20,000 assets reaches exactly the reachable ids.

### Kinds and sizes

The site holds only the content the mirror keeps, the project plan's list: pages, images,
documents, audio and video. Stylesheets, scripts and icons are not part of it. An asset's kind comes
from its own id, so the mix holds exactly. Each kind has a share of reachable assets and a lognormal
size, clamped to `[fileSizeMin, fileSizeMax]`; together they are `fileSizeDistribution`:

| Kind | Share | Median size | Spread | Served as |
| --- | --- | --- | --- | --- |
| page | 35% | 15 KB | 1.4 | `text/html`, `/p/<id>` |
| image | 60.6% | 10 KB | 1.8 | `image/jpeg` |
| document | 4% | 150 KB | 1.2 | `application/pdf` |
| audio | 0.3% | 3 MB | 0.8 | `audio/mpeg` |
| video | 0.1% | 10 MB | 1.0 | `video/mp4` |

The wide spreads of pages and images carry the small-object load (stubs and short notices;
thumbnails and spacers): 7.0% of all files measured under 1 KB, and the smallest reach the 40-byte
floor. A share `typeMismatchShare` of assets serve a content type that does not match their
extension.

### Duplicate content

- A share `duplicateContentShare` of non-page assets take their bytes from a popular item in a
  shared pool of their own kind, drawn log-uniformly, so the same bytes appear at many URLs.
- Shared content ids sit above `assetCount`, one block per kind, so they never collide with an
  asset id; content keys are integers unique by construction, standing for SHA-256 of virtual bytes.
- Size follows the content id, so every URL with the same bytes reports the same size and kind.
- Pages never duplicate: two pages with the same bytes would have to carry the same links. Pages
  appear at many URLs through noisy variants instead.

### Links and their mess

Each page's out-links, computed from its id:

- **Clean:** its child pages and its own resources (the backbone), and `crossLinksPerPage` (20)
  cross-links to targets drawn log-uniformly over `[0, R)`, so low ids (the home page, shared
  navigation) draw most inbound links.
- **Mess:** enough extra links that each group reaches its share of all out-links; each link's
  group, class and form come from its own salted hash. The four run variables set the groups, and
  fixed weights split each group into classes:

| Group (run variable, default) | Classes, by weight |
| --- | --- |
| external (`externalLinkShare`, 30%) | `external` 0.8 (other domains, `cdn.website.com`), `scheme` 0.2 (`mailto:`, `tel:`, `javascript:`, `data:`, `#top`) |
| out of scope (`outOfScopeShare`, 5%) | `dynamic` 0.8 (search, login, form, account, API), `trap` 0.2 (an endless calendar) |
| broken (`brokenResponseShare`, 3%) | `notFound` 0.35, `softNotFound` 0.15, `serverError` 0.1, `redirect` 0.2, `redirectChain` 0.1, `redirectLoop` 0.05, `redirectOffDomain` 0.05 |
| noisy (`noisyUrlShare`, 10%) | `variant`: tracking or session parameters, case, a trailing slash, a relative or protocol-relative href |

Clean links are root-relative, as a site's own links usually are. A page averages 44 out-links.

### Ground truth and the server

- Every link carries its class, a closed literal union (`UrlClass`), and, for assets, variants and
  redirects to an asset, the asset it stands for.
- `respond(url)` answers any URL the generator emits, by a table of routes over the lowercased path:
  an asset answers 200 with its content type, size, content id and links, and as `variant` at any
  non-canonical form; the mess answers as its class says (404, a soft 404 with status 200, 503, a
  301 whose chain ends at its asset or loops, a 301 off the domain); another host or scheme answers
  status 0.
- A trap page answers with three links to more trap pages, so a trap never ends but each step stays
  small. An orphan answers if asked for by URL, though nothing links to it.

### Page bytes

Real HTML, with links hidden in `srcset`, CSS `url()`, `<link>` and `<base>`, waits for the crawler
that parses it (the minimal-surface rule); the crawler's plan renders each page's links into bytes
from `linksOf`.

## Options considered

- **A counter-based hash** (chosen): any asset in any order, nothing stored. **Sequential streams,
  as the fleet uses:** not taken; reaching asset k would mean drawing every value before it.
- **An id layout that computes structure** (chosen). **A generated, stored graph:** not taken; a
  billion assets and 44 billion links will not fit in memory, and storing them defeats the proxy.
  **Uniform random links:** not taken; no hubs, and reachability would need a separate guarantee.
  **A deep, narrow site:** not taken as the default; it suits a later stress preset.
- **Kind from the asset's own id** (chosen). **Kind from a duplicate's content id:** tried first and
  dropped before any run; a log-uniform draw puts about 3% of duplicates on one content id, so a
  single unlucky kind (one video) would have reshaped the kind mix and the total size.
- **Floating-point resource slices:** not taken; `p × (R - P)` loses precision past 2^53.
- **Fixed absolute tolerances on shares:** used first and replaced; ±0.2% let a 0.15% share pass at
  zero. Standard errors scale with the share.
- **Rendering page bytes now:** not taken, by the user's choice in plan mode.
- **Only the content the mirror keeps** (chosen). **Stylesheets, scripts and icons as well:** built
  first and removed in review; the mirror keeps the content that matters, which the plan lists as
  pages, images, documents, audio and video. **Keeping them as links the crawl must skip:** not
  taken; more mess to test, for no content the mirror needs.
- **Small files from wide spreads on pages and images** (chosen). **A tiny-file kind (icons):** it
  carried the small-object load in the first build, and went with the other non-content kinds.
  **No small-file target:** not taken; the plan names small objects at scale as a hard problem.

## Consequences

- The crawler, the run reports and the round-trip check all read one source of truth: `respond`,
  `linksOf`, `assetAt` and the ground-truth classes.
- Anyone can measure every corpus statistic over the full id space at any time, by sampling in seconds
  or exactly in minutes.
- The crawl's completeness counts the reachable ids `[0, R)`; orphans never count.
- Every default is **unvalidated**: no measurement of a real site fits them. Re-evaluate if a crawl of
  a real site's structure turns up (refit the mix, shares and fan-out), if page bytes need a
  different link layout, or if the exact pass disagrees with the sampled total.

[^lowbias32]: hash-prospector, Chris Wellons, <https://github.com/skeeto/hash-prospector>
