# Architecture

Where the code lives and the rules for its layout. For the system the code simulates, see the
[design doc](design.md).

## Code organization

`src/` groups its code by concern, and a folder appears only when its first file arrives. The
folders so far:

| folder | holds |
| --- | --- |
| `src/tasks/` | one thin entry point per `deno task`, each `await runTask(main)`: `doctor.ts`, `estimates.ts`, `lint_docs.ts`, `lint_security.ts`, `measure_churn.ts`, `corpus_stats.ts`, `measure_proxy.ts`, `cost.ts`, `measure_crawl.ts`, `crawl.ts` |
| `src/analysis/` | `estimates.ts`, the closed-form estimates the design doc cites, behind `deno task estimates`; `cost.ts`, the cost model [ADR-0004](adr/0004-full-scale-by-proxy.md) cites, behind `deno task cost` |
| `src/sim/` | the simulation ([ADR-0002](adr/0002-simulation-model.md)): `random.ts` (seeded streams and samplers), `event_queue.ts` (the discrete-event heap), `fleet.ts` (node state and churn, as steps a protocol can share the queue with), `network.ts` (message delays and a pool for message payloads), `window.ts` (windows of virtual time, and the barrier threads meet at between them) and `mailbox.ts` (what one thread's processes send another's during a window), both for [ADR-0008](adr/0008-crawl-at-full-scale.md#the-windowed-engine) |
| `src/corpus/` | website.com ([ADR-0003](adr/0003-corpus-generator.md)): `hash.ts` (the counter-based hash), `layout.ts` (the id layout), `config.ts` (defaults), `assets.ts`, `links.ts`, `server.ts` (`respond`), `stats.ts` |
| `src/crawl/` | the crawl ([ADR-0005](adr/0005-frontier-and-seen-set.md), [ADR-0006](adr/0006-coordination-and-completion.md), [ADR-0007](adr/0007-crawler-rules.md)): `canonical.ts` (the crawler's rules), `score.ts` (the rules against ground truth), `frontier.ts` (shards and the seen-set), `coordination.ts` (the modeled group), `crawl.ts` (the crawl on the event queue), `scenarios.ts` (the spike's runs and tables), `link_work.ts` (the part of a page fetch that depends only on the page), `link_worker.ts` and `cores.ts` (that work on worker threads, timed across cores). For the crawl at full scale ([ADR-0008](adr/0008-crawl-at-full-scale.md)): `keys.ts` (compact keys), `key_set.ts` and `key_queue.ts` (the frontier's set of non-asset keys and its queues), `fetch_work.ts` (a fetch by text and by ids, and their comparison), `shard_loop.ts` (one loop thread's part of the windowed crawl), `windowed.ts` (the windowed engine: threads, shared memory, merged counts), `loop_worker.ts` (a loop thread's entry), `fetch_ring.ts` and `fetch_ring_worker.ts` (fetch threads over shared slots), `link_store.ts` (link records held until they arrive), `stats.ts` (counts, and their sum over threads), `full_scale.ts` (the full-scale run, its limits and its checks) |
| `src/proxy/` | full scale by proxy ([ADR-0004](adr/0004-full-scale-by-proxy.md)): `availability.ts` (unreadable chunks by scan, sample and exact analysis), `loss.ts` (permanent loss by direct simulation, importance sampling and closed form), `validation.ts` (the agreement checks and their tables) |
| `src/shared/` | `task.ts` (the runner), `deno_version.ts` (`MIN_DENO`), `repo_files.ts` (the repo walker) |
| `src/lint/` | `docs.ts` and `security.ts`, the mechanical checks behind `lint:docs` and `lint:security` |
| `src/setup/` | `doctor.ts`, the checks behind `deno task doctor` |

The rules, enforced by `test/structure_test.ts`:

- **No loose files** directly in `src/`.
- **Only entry points exit.** `src/tasks/*` and the runner `src/shared/task.ts` are the only code that
  calls `Deno.exit` or reads `Deno.args`, so every library module is safe to import from a test.
- **One way in.** Every task entry point runs through `runTask()`, which checks the Deno version first,
  and every `deno run` task in `deno.json` points at a file in `src/tasks/`.
- **Tests mirror sources:** `test/lint/docs_test.ts` tests `src/lint/docs.ts`, and every test file
  has a source file at the mirrored path.
- **Types apart from code** ([types.md](rules/types.md)): a module's types and interfaces live in a
  `types/` folder beside it, in a file named after it (`src/lint/types/docs.ts` for
  `src/lint/docs.ts`), and a types file holds nothing else.
- **Object constants state their type:** a top-level object constant names its type
  (`DEFAULT_FLEET: FleetConfig`) instead of leaving it to inference.

Shapes that stay inside the process, such as `FleetConfig` and `ChurnStats`, are TypeScript types
in those `types/` files. Data that enters from outside the process gets a Zod schema in
`src/model/schemas.ts` at its one boundary ([toolchain.md](rules/toolchain.md),
[types.md](rules/types.md)); the run configuration file is the first, and `FleetConfig` becomes the
shape its schema produces.
