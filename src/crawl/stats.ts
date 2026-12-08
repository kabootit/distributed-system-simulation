/**
 * A crawl's counts (src/crawl/types/crawl.ts): an empty set to count into, and the sum of the
 * sets that several loop threads counted, each for its own part of one crawl.
 */
import type { CrawlStats } from "./types/crawl.ts";

/** Counts at zero, for a crawl that has `reachable` assets to reach. */
export function emptyStats(reachable: number): CrawlStats {
  return {
    completedAt: undefined,
    reachable,
    assetsDone: 0,
    unfinished: 0,
    fetches: 0,
    duplicateFetches: 0,
    storedOther: 0,
    otherUrls: 0,
    deepestAsset: 0,
    outcomes: { stored: 0, redirect: 0, notFound: 0, serverError: 0, emptyPage: 0 },
    skips: { notWeb: 0, samePage: 0, offDomain: 0, query: 0, disallowed: 0, tooDeep: 0 },
    linksFound: 0,
    linksSent: 0,
    linksReceived: 0,
    linksNew: 0,
    linkResends: 0,
    batches: 0,
    batchesExpired: 0,
    unackedAtDone: 0,
    ownerChanges: 0,
    shardStall: 0,
    groupRetries: 0,
    messages: 0,
    events: 0,
    snapshots: 0,
    pendingPeak: 0,
    memoryBytes: 0,
    bytesFetched: 0,
    linksSeenAhead: 0,
    sampled: 0,
    mismatches: 0,
    resultWaits: 0,
    peakRss: 0,
    stoppedBy: undefined,
    loopSeconds: {},
    seconds: 0,
  };
}

/** Add `part`'s counts into `total`, entry by entry. */
function addInto<K extends string>(total: Record<K, number>, part: Record<K, number>): void {
  (Object.keys(part) as K[]).forEach((key) => (total[key] += part[key]));
}

/**
 * The counts of one crawl from the counts of its threads. Counts add up; the deepest asset and
 * the memory figures take the largest; the completion time, the pending peak and the reason for
 * a stop belong to the whole crawl, and the caller sets them.
 */
export function mergeStats(parts: CrawlStats[]): CrawlStats {
  const total = emptyStats(parts[0].reachable);
  const largest: (keyof CrawlStats)[] = ["deepestAsset", "memoryBytes", "peakRss"];
  const whole: (keyof CrawlStats)[] = ["reachable", "completedAt", "pendingPeak", "seconds"];
  parts.forEach((part) => {
    (Object.keys(part) as (keyof CrawlStats)[]).forEach((key) => {
      const value = part[key];
      if (typeof value !== "number" || whole.includes(key)) return;
      const sum = total as unknown as Record<string, number>;
      sum[key] = largest.includes(key) ? Math.max(sum[key], value) : sum[key] + value;
    });
    addInto(total.outcomes, part.outcomes);
    addInto(total.skips, part.skips);
  });
  return total;
}
