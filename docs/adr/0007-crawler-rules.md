---
type: ADR
id: "0007"
title: "The crawler's rules: canonical URLs, scope, breadth-first order and a depth limit"
description: "The crawler follows a link when its canonical form is a web URL on the one origin, with no query left once tracking parameters go, outside the operator's exclusions and within link depth 32. It crawls breadth-first, sends redirects back through the frontier, and does not store an empty page. Scored against the corpus's ground truth, the rules keep or skip every class of URL as they should; trap pages, which answer like real pages, stay bounded at about 700."
status: active
date: 2026-12-07
---

# ADR-0007: The crawler's rules: canonical URLs, scope, breadth-first order and a depth limit

**Status:** Active · **Date:** 2026-12-07

## References

- [Design doc, decisions at a glance](../design.md#decisions-at-a-glance): this ADR decides the
  "Crawl order" row and the hard problem "Crawl edge cases".
- [Project plan, corpus](../plans/2026-11-30-project-plan.md#corpus): the mess a crawl must
  survive. [ADR-0003](0003-corpus-generator.md#ground-truth-and-the-server): the generator's URL
  classes, the ground truth that scores these rules.
- [ADR-0005](0005-frontier-and-seen-set.md): the frontier the rules feed, with the spike's table of
  runs. [ADR-0006](0006-coordination-and-completion.md): the completion signal.
- [Deliverable plan](../plans/2026-12-07-crawl-decisions.md) and
  [delivery note](../notes/2026-12-07-crawl-decisions.md).

## Context

A page's links are messy: the same asset under many URLs, links to other sites and to things that
are not web pages, dynamic endpoints, broken links, redirects in chains and loops, and pages that
generate more pages without end. The crawler must keep every asset once and nothing else, judging
only from what a real crawler sees: the link's text, the page it sits on, and the response. The
corpus labels every URL with its true class, so a run can score the rules; the rules themselves
never read the label.

`deno task measure:crawl` (an Apple M1 Max, Deno 2.9.8, 2026-12-07) follows every link of 10,000
pages sampled from the target-scale corpus the way the crawl would, redirects included, and
compares what the rules keep with what each link's class says they should. A link that stands for
an asset must end at that asset; any other must end with nothing kept:

| URL class | Links | Kept as the right asset | Skipped | Missed | Wrongly kept | Result |
| --- | --- | --- | --- | --- | --- | --- |
| asset | 228,637 | 228,637 | 0 | 0 | 0 | pass |
| external | 105,251 | 0 | 105,251 | 0 | 0 | pass |
| variant | 43,746 | 43,746 | 0 | 0 | 0 | pass |
| scheme | 26,529 | 0 | 26,529 | 0 | 0 | pass |
| dynamic | 17,833 | 0 | 17,833 | 0 | 0 | pass |
| notFound | 4,628 | 0 | 4,628 | 0 | 0 | pass |
| trap | 4,452 | 0 | 0 | 0 | 4,452 | bounded |
| redirect | 2,664 | 2,664 | 0 | 0 | 0 | pass |
| softNotFound | 2,054 | 0 | 2,054 | 0 | 0 | pass |
| redirectChain | 1,323 | 1,323 | 0 | 0 | 0 | pass |
| serverError | 1,306 | 0 | 1,306 | 0 | 0 | pass |
| redirectOffDomain | 667 | 0 | 667 | 0 | 0 | pass |
| redirectLoop | 648 | 0 | 648 | 0 | 0 | pass |

Every class passes except `trap`, marked bounded: nothing in a trap page's response sets it apart
from a real page, so the rules follow each trap link, and [the depth limit](#the-depth-limit)
bounds how far. The 4,452 trap links above name at most 360 calendar pages, 30 years of 12 months, from which the trap goes on.

## Decision

**The crawler follows a link when its canonical form is an http or https URL on the one origin,
carries no query once tracking parameters go, lies outside the operator's exclusions, and sits
within link depth 32. It crawls breadth-first by the depth at which the crawl first found a URL. A
redirect's target goes back through the frontier one level deeper. The crawl stores a response when it
has content or links.**

### Canonical URLs

A link becomes one canonical URL, so every form of an asset's URL dedups to one seen-set entry:

- resolved against the page it sits on, which handles relative and protocol-relative forms;
- on the one origin, `https://website.com`, whether the link said http or https;
- its path lowercased, with no trailing slash;
- its fragment dropped, and its tracking parameters dropped: `sessionid`, `ref`, and any name
  starting `utm_`.

### Scope

The crawler skips a link before any fetch, and counts the reason, when the link is:

- not a web URL: `mailto:`, `tel:`, `javascript:`, `data:`, or text no parser accepts;
- a fragment of its own page;
- on another host, subdomains included;
- carrying a query after the tracking parameters go: a static mirror cannot answer a query;
- under one of the operator's excluded path prefixes (`crawlDisallow`), the stand-in for a site's
  robots exclusions: `/login`, `/account/`, `/api/`;
- deeper than the depth limit.

### Responses

- The crawl stores a 200 with content or links, and judges its links.
- The crawl records a redirect, and judges its target as a link one level deeper. The target goes to
  the frontier like any link, so the seen-set ends a redirect loop and the depth limit ends a
  chain that never repeats. A redirect off the origin stops at the scope rule.
- A 404 and a 5xx store nothing. The corpus answers the same way every time, so the spike does
  not retry a 5xx.
- A 200 with neither content nor links is the site's empty or error template, a soft 404, and
  stores nothing. In the spike a page has no bytes, so this rule reads the absence of content; the
  build compares bytes against the template's once pages have bytes.

### Order

- Breadth-first: each shard leases its shallowest pending URLs first
  ([ADR-0005](0005-frontier-and-seen-set.md#the-seen-set)), so the site's shallow pages come early
  and deep generated pages late.
- A URL's depth is the depth at which some worker first found it, which depends on which link
  arrives first. It can exceed the shortest path: a page first reached at the end of a redirect
  chain passes that extra depth on to its children.

### The depth limit

- `crawlDepthLimit` is 32. It bounds what the scope rules cannot recognize: a trap page answers
  like any real page, with a 200 and links to more of its kind.
- **Too tight a limit loses assets, silently.** A test crawls a 20,000-asset corpus with a limit of
  4 and comes up short. In the spike's runs the deepest asset sat at depth 7 to 14 on a corpus
  about six levels deep ([ADR-0005](0005-frontier-and-seen-set.md#context)); the target-scale
  corpus is two levels deeper. A limit of 32 leaves at least twice the deepest asset seen, and
  every run reports its deepest asset so the headroom shows. The runs of
  [ADR-0008](0008-crawl-at-full-scale.md) since: depth 12 at 10^9 assets under default churn, and
  depth 16 once, at 10^6 assets on the full fleet under harsh churn, where late links let longer
  paths arrive first. That is half the limit, the point this ADR set for a second look; no run
  lost an asset.
- **A loose limit costs little here.** The corpus's trap is a calendar, whose links merge (many
  paths lead to the same month), so it grows slowly with depth: every run stored about 700 trap
  pages at a limit of 32, whatever the corpus's size.
  How many depends on which link reaches a trap page first, so the count varies between runs by a
  few dozen. A trap that branched without merging would grow far faster, and would need a budget
  per site section; the corpus has none, so the spike does not build one.

### Defaults

The run variables this ADR sets, each unvalidated against a real site:

| Variable | Default | Why |
| --- | --- | --- |
| `crawlDepthLimit` | 32 | at least twice the deepest asset the spike saw |
| `crawlDisallow` | `/login`, `/account/`, `/api/` | the corpus's dynamic endpoints that carry no query |

## Options considered

- **Rules that never read ground truth** (chosen). **Skipping by the generator's class:** not
  taken; it would measure nothing.
- **Redirects through the frontier** (chosen). **The worker following a redirect itself, with a hop
  limit:** not taken; the seen-set and the depth limit already end loops and endless chains, and a
  second limit is one more variable.
- **A depth limit** (chosen). **A budget per URL pattern,** the design doc's first answer: not
  taken; a pattern that folds digits together puts every real page whose id is all digits into
  one pattern, far past any budget that would stop the calendar, and a budget per path prefix
  cannot tell `/p/`, with a third of a billion real pages, from `/calendar/`.
- **A depth limit of 16:** the first default, raised; the deepest asset reached 14.
- **Excluding dynamic endpoints by an operator's list** (chosen). **Recognizing them from the
  response:** not possible in general; a login page is a real page. In the corpus they answer
  with no content, so the empty-page rule would also drop them, which a test records.

## Consequences

- The crawl's result is checkable against ground truth class by class, and `measure:crawl` fails
  if the rules miss a class or wrongly keep one.
- About 700 trap pages enter the mirror, bounded but not excluded.
- Depth is not the shortest path, so the limit needs headroom and the run reports how much it had.
- The crawl build renders page bytes and parses links out of them (`srcset`, CSS `url()`,
  `<link>`, `<base>`), and moves the empty-page rule to a comparison of bytes.
- Re-evaluate if a real site's traps branch without merging, if no list covers its dynamic endpoints,
  or if a run's deepest asset nears half the limit.
