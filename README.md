# distributed-system-simulation

## What

A local simulation of a distributed web archive, run on one machine. The archive crawls a static website
once and stores a complete, retrievable mirror across a fleet of unreliable nodes, with no central
storage; any client can then fetch any asset, or the whole site, as verified bytes, while about 10%
of the nodes are offline at any moment.

The target scale is about 1 billion assets (under 100 TB) on about 100,000 nodes (over 10 PB). No
single machine holds that, so the simulation runs at the full nominal scale and cuts the cost of
representing it instead: sizes and hashes as numbers, state computed on demand, typed arrays, virtual
time, and a slice of the fleet simulated message by message. Each number it reports names the
technique behind it and the check that validates it. The website itself, website.com, is synthetic:
a seeded generator produces it, mess included (external links, broken responses, noisy URLs, pages
that never end), and the simulation never touches the network.

**Status: project setup, system design, the simulation model, the corpus, the scale rule and the crawl's decisions.** The conventions,
tooling and [system design](docs/design.md) exist.
[ADR-0002](docs/adr/0002-simulation-model.md) decides and measures the simulation's model: a
deterministic discrete-event loop that churns 100,000 nodes at about 5 million events a second.
[ADR-0003](docs/adr/0003-corpus-generator.md) decides the synthetic website.com: a billion assets,
about 86 TB of pages, images, documents, audio and video, generated on demand with the mess of a real site and a ground-truth label on every URL.
[ADR-0004](docs/adr/0004-full-scale-by-proxy.md) decides how results reach full scale: a
measurement runs whole when a cost model says it fits a 16 GB, 10-minute run, and otherwise uses a
proxy checked against the whole thing, as a scan of a billion chunks checks sampling.
ADR-0005 to ADR-0007 decide the crawl
([frontier](docs/adr/0005-frontier-and-seen-set.md),
[coordination](docs/adr/0006-coordination-and-completion.md),
[crawler rules](docs/adr/0007-crawler-rules.md)): a spike crawls a million-asset site to a
completion signal and reaches every asset, even when each node drops out about every ten minutes.
The other design decisions and the rest of the simulation come next, in the order the
[project plan](docs/plans/2026-11-30-project-plan.md) sets out.

## Quick start

Install Deno 2.9.8 or later ([requirements](docs/requirements.md)), then, from the repo folder:

```sh
deno task doctor   # check the requirements
deno task lint     # format check, lint, type-check, tests, docs and security checks
```

Documentation starts at [docs/README.md](docs/README.md).

## Working on it

The project uses a process for an LLM working with a human in the loop: plans start in plan mode,
every change stops for review, and nothing commits, installs or publishes without an explicit
request. [CLAUDE.md](CLAUDE.md) is the entry point for an agent, and [docs/rules/](docs/rules/)
holds the rules.

## Attributions

- The conventions, rules, skills and linters come from an LLM project template, which in turn adapts
  the [Tranquil projects'](https://github.com/tranquillabs) development rules.

## License

[MIT](LICENSE.md).
