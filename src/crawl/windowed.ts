/**
 * The windowed crawl (ADR-0008): the crawl's loop split across threads. Each loop thread runs
 * some of the frontier's shards (src/crawl/shard_loop.ts); the threads share the seen bits and
 * meet between windows of virtual time to hand over what their shards sent each other. The same
 * seed gives the same crawl on any number of threads, one included.
 */
import type { Corpus } from "../corpus/types/assets.ts";
import { withDeadline } from "../shared/deadline.ts";
import { createMailboxShare } from "../sim/mailbox.ts";
import type { FleetConfig } from "../sim/types/fleet.ts";
import type { MailboxCapacity } from "../sim/types/mailbox.ts";
import { createWindowShare } from "../sim/window.ts";
import { closeFetchWork, createFetchShare, createFetchWork } from "./fetch_ring.ts";
import { createSeenBits } from "./frontier.ts";
import { runShardLoop } from "./shard_loop.ts";
import { mergeStats } from "./stats.ts";
import type { CrawlConfig, CrawlStats } from "./types/crawl.ts";
import type { FetchThreadSetup } from "./types/fetch_ring.ts";
import type { LoopSetup } from "./types/shard_loop.ts";

/**
 * What all the mailboxes one thread writes hold together, between two meetings: far more than a
 * window's traffic at the target scale, so a full mailbox means a fault, and it throws.
 */
const LINKS_PER_THREAD = 1 << 21;
const SHORTS_PER_THREAD = 1 << 23;
const RECORDS_PER_THREAD = 1 << 15;

/**
 * Seconds past the wall limit that the calling thread gives the loop threads to stop on their
 * own and hand over their counts, before it ends them.
 */
const GRACE_SECONDS = 10;

/** How much one of `threads` × `threads` mailboxes holds, for a crawl of `shards` shards. */
function mailboxCapacity(threads: number, shards: number): MailboxCapacity {
  return {
    links: Math.ceil(LINKS_PER_THREAD / threads),
    shorts: Math.ceil(SHORTS_PER_THREAD / threads),
    // A snapshot round sends every shard a poll in one window, and they answer in another.
    records: Math.ceil(RECORDS_PER_THREAD / threads) + 2 * shards,
  };
}

/** Run one loop thread on a worker thread, and wait for what it counted. */
function runOnThread(setup: LoopSetup, workers: Worker[]): Promise<CrawlStats> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./loop_worker.ts", import.meta.url), { type: "module" });
    workers.push(worker);
    worker.onmessage = (event: MessageEvent<CrawlStats>): void => resolve(event.data);
    worker.onerror = (event: ErrorEvent): void => {
      event.preventDefault();
      reject(new Error(`loop thread ${setup.thread}: ${event.message}`));
    };
    worker.postMessage(setup);
  });
}

/**
 * Run a crawl of `corpus` on a fleet with the loop split across `threads` threads, from the seed
 * URL to the completion signal, the time limit or a limit of the machine. With `fetchThreads`
 * above 0, that many more threads do the fetch work for all the loop threads; with 0, each loop
 * thread does its own. With one loop thread and no fetch threads, everything runs on the calling
 * thread.
 */
export async function runWindowed(
  corpus: Corpus,
  fleetConfig: FleetConfig,
  config: CrawlConfig,
  threads: number,
  fetchThreads = 0,
): Promise<CrawlStats> {
  const started = performance.now();
  if (config.work !== "ids" || config.eventMode !== "batched") {
    throw new Error("crawl: the windowed engine fetches by ids, with batched events");
  }
  const capacity = mailboxCapacity(threads, config.shards);
  const seen = createSeenBits(corpus);
  const fetchWork = fetchThreads > 0 ? createFetchWork() : undefined;
  const shares = Array.from(
    { length: threads },
    () => fetchThreads > 0 ? createFetchShare(corpus) : undefined,
  );
  const shared = {
    corpus: corpus.config,
    fleet: fleetConfig,
    crawl: config,
    threads,
    seen,
    window: createWindowShare(threads),
    mail: Array.from(
      { length: threads },
      () => Array.from({ length: threads }, () => createMailboxShare(capacity)),
    ),
    fetchWork,
  };
  const setupOf = (thread: number): LoopSetup => ({ ...shared, thread, fetch: shares[thread] });
  const workers: Worker[] = [];
  // The fetch threads serve until the loop threads are done; a fault on one fails the crawl.
  const fetchFault = new Promise<never>((_, reject) => {
    const setup: FetchThreadSetup = {
      corpus: corpus.config,
      rules: config.rules,
      sampleShare: config.sampleShare,
      seen,
      shards: config.shards,
      shares: shares.flatMap((share) => share === undefined ? [] : [share]),
      work: fetchWork ?? new SharedArrayBuffer(0),
    };
    Array.from({ length: fetchThreads }, (_, index) => {
      const worker = new Worker(new URL("./fetch_ring_worker.ts", import.meta.url), {
        type: "module",
      });
      workers.push(worker);
      worker.onerror = (event: ErrorEvent): void => {
        event.preventDefault();
        reject(new Error(`fetch thread ${index}: ${event.message}`));
      };
      worker.postMessage(setup);
    });
  });
  // Loop thread 0 stops the crawl at its wall limit, but threads stuck waiting on each other
  // never reach that check. The calling thread keeps a deadline of its own, a little past the
  // limit, and ends every thread when it passes.
  const onThreads = (): Promise<CrawlStats[]> =>
    withDeadline(
      Promise.race([
        Promise.all(
          Array.from({ length: threads }, (_, thread) => runOnThread(setupOf(thread), workers)),
        ),
        fetchFault,
      ]),
      config.wallLimit + GRACE_SECONDS,
      "crawl: the loop threads did not stop at the wall limit",
    ).finally(() => {
      if (fetchWork !== undefined) closeFetchWork(fetchWork);
      workers.forEach((worker) => worker.terminate());
    });
  const parts = threads === 1 && fetchThreads === 0
    ? [runShardLoop(setupOf(0))]
    : await onThreads();
  // Thread 0 runs the group and keeps the limits, so what belongs to the whole crawl is its.
  const stats = mergeStats(parts);
  stats.completedAt = parts[0].completedAt;
  stats.stoppedBy = parts[0].stoppedBy;
  stats.pendingPeak = parts[0].pendingPeak;
  stats.loopSeconds = parts[0].loopSeconds;
  stats.seconds = (performance.now() - started) / 1000;
  return stats;
}
