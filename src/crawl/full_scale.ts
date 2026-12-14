/**
 * The crawl at full scale (ADR-0008): the target's fleet and shards, default churn, the windowed
 * engine with fetches by ids on threads of their own, and two hard limits. A crawl that passes a
 * limit stops and fails.
 */
import { assetAt, createCorpus } from "../corpus/assets.ts";
import { DEFAULT_CORPUS } from "../corpus/config.ts";
import { mix32 } from "../corpus/hash.ts";
import type { Corpus } from "../corpus/types/assets.ts";
import { DEFAULT_FLEET, SECOND } from "../sim/fleet.ts";
import { DEFAULT_CRAWL } from "./crawl.ts";
import type { CrawlConfig, CrawlStats } from "./types/crawl.ts";
import { runWindowed } from "./windowed.ts";
import type {
  BytesCheck,
  CrawlEstimate,
  CrawlLimits,
  CrawlSetup,
  FullScaleRun,
} from "./types/full_scale.ts";
import type { Scenario } from "./types/scenarios.ts";

/** The crawl's hard limits: 10 minutes of wall time and 16 GB of resident memory. */
export const LIMITS: CrawlLimits = { wallSeconds: 600, memoryBytes: 16e9 };

const TWO_32 = 2 ** 32;

/** Assets sampled for the bytes estimate, and how far the crawl's bytes may sit from it. */
export const BYTES_SAMPLE = 2_000_000;
export const BYTES_TOLERANCE = 5;

/**
 * The rates the recorded runs measured on 3 loop and 5 fetch threads (ADR-0008: 431 to 444 s and
 * 13.3 to 14.1 GB at 10^9 assets, 43 s and 4.3 GB at 10^8), for the estimate a run prints
 * first: seconds and bytes per asset, on top of a fixed start.
 */
const SECONDS_PER_ASSET = 0.44e-6;
const BYTES_PER_ASSET = 11;
const FIXED_SECONDS = 2;
const FIXED_BYTES = 3e9;

/** The layout of threads the runs at 10^8 assets found fastest on a 10-core machine. */
export const LOOP_THREADS = 3;
export const FETCH_THREADS = 5;

/** What a crawl of `assets` assets should take. */
export function estimate(assets: number): CrawlEstimate {
  return {
    seconds: FIXED_SECONDS + assets * SECONDS_PER_ASSET,
    bytes: FIXED_BYTES + assets * BYTES_PER_ASSET,
  };
}

/**
 * The target's crawl for a corpus of `assets` assets: every default, on `threads` loop threads
 * and `fetchThreads` fetch threads.
 */
export function targetSetup(assets: number, threads: number, fetchThreads: number): CrawlSetup {
  return {
    name: `full fleet, default churn, ${threads} loop and ${fetchThreads} fetch threads`,
    corpus: { ...DEFAULT_CORPUS, assetCount: assets },
    fleet: DEFAULT_FLEET,
    crawl: DEFAULT_CRAWL,
    threads,
    fetchThreads,
  };
}

/** A setup as the scenario the crawl's tables describe. */
function scenarioOf(setup: CrawlSetup): Scenario {
  return {
    name: setup.name,
    assets: setup.corpus.assetCount,
    nodes: setup.fleet.nodeCount,
    shards: setup.crawl.shards,
    eventMode: "batched",
    churn: "default",
    work: "ids",
    engine: "windowed",
    threads: setup.threads,
    fetchThreads: setup.fetchThreads,
    mirrors: undefined,
  };
}

/**
 * The bytes a crawl fetched beside the corpus's own figure: the mean size of `samples` reachable
 * assets, picked by a hash of their rank, times the reachable assets.
 */
export function checkBytes(corpus: Corpus, fetched: number, samples = BYTES_SAMPLE): BytesCheck {
  const { reachable } = corpus.layout;
  // A loop: a running sum and sum of squares over the sample.
  let sum = 0;
  let squares = 0;
  for (let i = 0; i < samples; i++) {
    // Scaled, not taken modulo: 2^32 is no multiple of the count, and a remainder would pick
    // the lowest ids, which are the pages, more often than the rest.
    const size = assetAt(corpus, Math.floor(mix32(i) / TWO_32 * reachable)).size;
    sum += size;
    squares += size * size;
  }
  const mean = sum / samples;
  const variance = squares / samples - mean * mean;
  const standardError = reachable * Math.sqrt(variance / samples);
  const expected = reachable * mean;
  return {
    fetched,
    estimate: expected,
    standardError,
    apart: Math.abs(fetched - expected) / standardError,
  };
}

/** Run a crawl on the windowed engine inside the limits, with the checks that validate it. */
export async function runFullScale(
  setup: CrawlSetup,
  profile: boolean,
  limits: CrawlLimits = LIMITS,
): Promise<FullScaleRun> {
  const scenario = scenarioOf(setup);
  const corpus = createCorpus(setup.corpus);
  const config: CrawlConfig = {
    ...setup.crawl,
    wallLimit: limits.wallSeconds,
    memoryLimit: limits.memoryBytes,
    profile,
  };
  const stats = await runWindowed(corpus, setup.fleet, config, setup.threads, setup.fetchThreads);
  const pass = stats.completedAt !== undefined && stats.stoppedBy === undefined &&
    stats.assetsDone === stats.reachable && stats.unfinished === 0 &&
    stats.unackedAtDone === 0 && stats.mismatches === 0;
  const bytes = checkBytes(corpus, stats.bytesFetched);
  return { run: { scenario, stats, pass }, bytes, pass: pass && bytes.apart <= BYTES_TOLERANCE };
}

const n = (value: number): string => Math.round(value).toLocaleString("en-US");
const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(2)} GB`;

/** A run against its two limits, as a markdown table. */
export function limitsTable(stats: CrawlStats, limits: CrawlLimits = LIMITS): string {
  const verdict = (inside: boolean): string => inside ? "pass" : "**fail**";
  return [
    "| Limit | Allowed | Used | Result |",
    "| --- | --- | --- | --- |",
    `| Wall time | ${n(limits.wallSeconds)} s | ${stats.seconds.toFixed(1)} s | ${
      verdict(stats.seconds <= limits.wallSeconds && stats.stoppedBy !== "wallLimit")
    } |`,
    `| Resident memory, at its highest check | ${gb(limits.memoryBytes)} | ${gb(stats.peakRss)} | ${
      verdict(stats.peakRss <= limits.memoryBytes && stats.stoppedBy !== "memoryLimit")
    } |`,
  ].join("\n");
}

/** What validates a full-scale run's numbers, as a markdown table. */
export function checksTable({ run: { stats: s }, bytes }: FullScaleRun): string {
  const verdict = (ok: boolean): string => ok ? "pass" : "**fail**";
  const tb = (value: number): string => `${(value / 1e12).toFixed(3)} TB`;
  return [
    "| Check | Measured | Against | Result |",
    "| --- | --- | --- | --- |",
    `| Assets done | ${n(s.assetsDone)} | ${n(s.reachable)} reachable, from the corpus | ${
      verdict(s.assetsDone === s.reachable && s.unfinished === 0)
    } |`,
    `| Completion signal | ${
      s.completedAt === undefined ? "none" : `at ${n(s.completedAt / SECOND)} s of virtual time`
    } | nothing pending or leased, no done report ahead of its links | ${
      verdict(s.completedAt !== undefined && s.unfinished === 0 && s.unackedAtDone === 0)
    } |`,
    `| URLs also fetched by text | ${n(s.sampled)} of ${n(s.fetches)} fetches | ${
      n(s.mismatches)
    } disagreements with the id path | ${verdict(s.mismatches === 0 && s.sampled > 0)} |`,
    `| Bytes fetched | ${tb(bytes.fetched)} | ${tb(bytes.estimate)} ± ${
      tb(bytes.standardError)
    } from ${n(BYTES_SAMPLE)} sampled assets, ${bytes.apart.toFixed(1)} standard errors apart | ${
      verdict(bytes.apart <= BYTES_TOLERANCE)
    } |`,
  ].join("\n");
}

/** Where the loop's wall time went, by kind of event, as a markdown table; empty with no profile. */
export function profileTable(stats: CrawlStats): string {
  const rows = Object.entries(stats.loopSeconds).filter(([, seconds]) => seconds >= 0.05)
    .toSorted(([, a], [, b]) => b - a);
  const total = rows.reduce((sum, [, seconds]) => sum + seconds, 0);
  return rows.length === 0 ? "" : [
    "| The loop's work | Wall time | Share of the run |",
    "| --- | --- | --- |",
    ...rows.map(([kind, seconds]) =>
      `| ${kind} | ${seconds.toFixed(1)} s | ${(100 * seconds / stats.seconds).toFixed(0)}% |`
    ),
    `| all of the above | ${total.toFixed(1)} s | ${(100 * total / stats.seconds).toFixed(0)}% |`,
  ].join("\n");
}
