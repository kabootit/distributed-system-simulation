# Architecture decision records

One file per decision, numbered in order. New ADRs start from [the template](0000-template.md) and
join this list; `lint:docs` fails on an ADR that this list does not link or that breaks the numbering.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-project-conventions.md) | Conventions from a template project, enforced in the repo; MIT and open source | active |
| [0002](0002-simulation-model.md) | Simulation model: discrete-event time, a typed-array fleet, renewal churn | active |
| [0003](0003-corpus-generator.md) | Corpus generator: a counter-based hash, a computed id layout, labeled mess | active |
| [0004](0004-full-scale-by-proxy.md) | Full scale by proxy: full fidelity when it fits, a validated proxy when it does not | active |
| [0005](0005-frontier-and-seen-set.md) | Frontier and seen-set: shards under a fenced lease, crawling at least once | active |
| [0006](0006-coordination-and-completion.md) | Coordination: one small group for leases and the completion signal | active |
| [0007](0007-crawler-rules.md) | The crawler's rules: canonical URLs, scope, breadth-first order and a depth limit | active |
| [0008](0008-crawl-at-full-scale.md) | The crawl at full scale: links as ids, compact keys, a loop split across threads | active |
| [0009](0009-run-configuration-and-reports.md) | Run configuration and reports: one schema, layered settings, a folder per run | active |
