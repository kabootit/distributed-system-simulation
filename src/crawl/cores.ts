/**
 * How the crawl's link work scales across this machine's cores (ADR-0005): the same pages, split
 * evenly over 1, 2, 4 and more worker threads, timed after a warm-up. The work is pure, so the
 * counts must not depend on the split.
 */
import { DEFAULT_CORPUS } from "../corpus/config.ts";
import { layoutOf } from "../corpus/layout.ts";
import type { CoreRun } from "./types/cores.ts";
import type { LinkWork, LinkWorkRequest } from "./types/link_work.ts";

/** Pages each worker runs before the timed part, so every thread has compiled the work. */
const WARMUP_PAGES = 5_000;

/** Ask a worker for a range of pages, and wait for its counts. */
function ask(worker: Worker, request: LinkWorkRequest): Promise<LinkWork> {
  return new Promise((resolve) => {
    worker.onmessage = (event: MessageEvent<LinkWork>): void => resolve(event.data);
    worker.postMessage(request);
  });
}

/**
 * Run the link work for `pages` pages of a corpus on `cores` worker threads. The pages are spread
 * evenly over the corpus's page ids, and each worker takes a contiguous share of that sample.
 */
async function runOn(cores: number, assetCount: number, pages: number): Promise<CoreRun> {
  const each = Math.floor(pages / cores);
  const step = Math.max(1, Math.floor(layoutOf({ ...DEFAULT_CORPUS, assetCount }).pages / pages));
  const workers = Array.from(
    { length: cores },
    () => new Worker(new URL("./link_worker.ts", import.meta.url), { type: "module" }),
  );
  const warmup: LinkWorkRequest = { assetCount, first: 1, count: WARMUP_PAGES, step: 1 };
  await Promise.all(workers.map((w) => ask(w, warmup)));
  const start = performance.now();
  const parts = await Promise.all(
    workers.map((w, i) => ask(w, { assetCount, first: i * each * step, count: each, step })),
  );
  const seconds = (performance.now() - start) / 1000;
  workers.forEach((w) => w.terminate());
  const work = parts.reduce((sum, part): LinkWork => ({
    pages: sum.pages + part.pages,
    links: sum.links + part.links,
    followed: sum.followed + part.followed,
    assetLinks: sum.assetLinks + part.assetLinks,
  }));
  return { cores, work, seconds };
}

/** The core counts to measure on a machine with `available` cores: 1, 2, 4, 8, and all of them. */
export function coreCounts(available: number): number[] {
  return [...new Set([1, 2, 4, 8, available])].filter((cores) => cores <= available)
    .sort((a, b) => a - b);
}

/** Measure the link work at each core count in turn, one after another. */
export function measureCores(
  counts: number[],
  assetCount: number,
  pages: number,
): Promise<CoreRun[]> {
  return counts.reduce(
    async (done: Promise<CoreRun[]>, cores): Promise<CoreRun[]> => [
      ...await done,
      await runOn(cores, assetCount, pages),
    ],
    Promise.resolve([]),
  );
}

/** Whether every run that covered the same pages found the same counts. */
export function sameWork(runs: CoreRun[]): boolean {
  const key = (run: CoreRun): string => Object.values(run.work).join();
  return runs.every((run) => run.work.pages !== runs[0].work.pages || key(run) === key(runs[0]));
}

/** The runs as a markdown table, with each run's speedup over the first. */
export function coresTable(runs: CoreRun[]): string {
  const rate = (run: CoreRun): number => run.work.pages / run.seconds;
  const n = (value: number): string => Math.round(value).toLocaleString("en-US");
  return [
    "| Cores | Pages a second | Links a second | Speedup | Wall time |",
    "| --- | --- | --- | --- | --- |",
    ...runs.map((run) =>
      `| ${run.cores} | ${n(rate(run))} | ${n(run.work.links / run.seconds)} | ${
        (rate(run) / rate(runs[0])).toFixed(1)
      }x | ${run.seconds.toFixed(1)} s |`
    ),
  ].join("\n");
}
