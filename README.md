# distributed-system-simulation

## What

A local simulation of a distributed system that crawls one static website and stores, serves and
redeploys it from a fleet of unreliable nodes.

## The challenge

Mirror a static website of about 1 billion assets across about 100,000 unreliable nodes, with no
central storage. Three problems at once:

1. **Crawl everything, once,** when the nodes that hold the crawl's own state keep dropping out.
2. **Keep every byte readable and verified,** with a tenth of the nodes offline at any moment
   and some coming back empty.
3. **Show it at full scale on one machine,** inside 10 minutes and 16 GB. The simulation keeps
   the scale and cuts the cost of representing it: sizes and hashes as numbers, state computed
   on demand, virtual time. Every number it reports names the check that validates it.

The website is synthetic and seeded, and the simulation never touches the network.

The crawl follows only links on the site's own domain, and never a link that leads outside it.

## The approach

The algorithms chosen for each part, by their usual names, and what each does here. The
[system design](docs/design.md) explains each one and its alternatives:

| Part | Algorithms | What they do here |
| --- | --- | --- |
| Crawl state | **[Hash partitioning](https://en.wikipedia.org/wiki/Shard_%28database_architecture%29)**, **[leases](https://en.wikipedia.org/wiki/Lease_%28computer_science%29) with fencing tokens**, **at-least-once delivery** | split the URLs into 1,024 shards, give each shard one owner at a time, and hand a URL out again when its worker vanishes |
| Crawl order | **[Breadth-first search](https://en.wikipedia.org/wiki/Breadth-first_search)**, **[URL normalization](https://en.wikipedia.org/wiki/URI_normalization)** | take the shallowest pages first, and treat every spelling of a URL as one |
| Knowing when the crawl ends | **Distributed termination detection**, **[consensus](https://en.wikipedia.org/wiki/Consensus_%28computer_science%29)** | declare the crawl complete once every shard has been idle over one common instant; the rule is the project's own |
| Storage (not built yet) | **[Content-addressed storage](https://en.wikipedia.org/wiki/Content-addressable_storage)**, **[consistent hashing](https://en.wikipedia.org/wiki/Consistent_hashing)**, **[replication](https://en.wikipedia.org/wiki/Replication_%28computing%29)**, **anti-entropy repair** | name each chunk by its hash, pick its nodes by that hash, and keep k copies alive |
| Reads (not built yet) | **[Merkle tree](https://en.wikipedia.org/wiki/Merkle_tree)** | check every chunk a node returns against one root hash |
| The simulation | **[Discrete-event simulation](https://en.wikipedia.org/wiki/Discrete-event_simulation)**, **parallel discrete-event simulation** with **conservative synchronization** | jump from event to event in virtual time; for the full-scale crawl, run on several threads that advance in step |
| Reaching full scale | **[Procedural generation](https://en.wikipedia.org/wiki/Procedural_generation)**, **[importance sampling](https://en.wikipedia.org/wiki/Importance_sampling)** | compute the site from a seed, storing nothing, and estimate data loss too rare to observe |

## Parameters

The defaults a run starts from. The [project plan](docs/plans/2026-11-30-project-plan.md#run-variables-reports-and-comparison)
lists every run variable:

| Parameter | Default |
| --- | --- |
| Assets | 1,000,000,000 files of 40 B to 100 MB, about 86 TB in all |
| Nodes | 100,000, offering 10 PB together |
| Nodes offline at any moment | 10%; an absence lasts 4 hours on average, with a long tail |
| A returning node comes back empty | 1 time in 1,000 |
| A read returns damaged bytes | 1 time in 1,000,000 |
| Message delay | median 50 ms, at least 5 ms; no bandwidth limit |
| Crawl | 1,024 frontier shards, batches of 64 URLs, link depth up to 32 |
| Copies of each stored object | not decided yet |
| Seed | 1; the same seed gives the same run |
| Limits on any run | 10 minutes and 16 GB, on an Apple M1 Max |

## Quick start

Install Deno 2.9.8 or later ([requirements](docs/requirements.md)), then, from the repo folder:

```sh
deno task doctor   # check the requirements
deno task lint     # format check, lint, type-check, tests, docs and security checks
deno task run      # a quick run: a million assets in a few seconds, with its report in runs/
```

`deno task run --set offlineFraction=0.2` changes a parameter, `deno task compare` sets two runs
side by side, and `deno task run --preset=target` runs the full scale, in about 7.5 minutes and
14 GB.

Documentation starts at [docs/README.md](docs/README.md).

## Working on it

The project uses a process for an LLM working with a human in the loop: plans start in plan mode,
every change stops for review, and nothing commits, installs or publishes without an explicit
request. [AGENTS.md](AGENTS.md) is the entry point for an agent, and [docs/rules/](docs/rules/)
holds the rules.

## Attributions

- The conventions, rules, skills and linters come from an LLM project template, which in turn adapts
  the [Tranquil projects'](https://github.com/tranquillabs) development rules.
- [Zod](https://github.com/colinhacks/zod) (MIT) checks the run configuration and the results.

## License

[MIT](LICENSE.md).
