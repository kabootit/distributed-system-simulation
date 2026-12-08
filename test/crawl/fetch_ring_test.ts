import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { createCorpus } from "../../src/corpus/assets.ts";
import { DEFAULT_CORPUS } from "../../src/corpus/config.ts";
import { mix32 } from "../../src/corpus/hash.ts";
import { DEFAULT_RULES } from "../../src/crawl/canonical.ts";
import {
  closeFetchWork,
  createFetchShare,
  createFetchWork,
  GROUP_URLS,
  RingFetch,
} from "../../src/crawl/fetch_ring.ts";
import {
  createContext,
  fetchGroup,
  OUTCOMES,
  requestFor,
  SKIP_REASONS,
} from "../../src/crawl/fetch_work.ts";
import { createSeenBits } from "../../src/crawl/frontier.ts";
import { ASSET_CODE } from "../../src/crawl/keys.ts";
import type { FetchThreadSetup } from "../../src/crawl/types/fetch_ring.ts";
import type { BatchUrls, BatchWork } from "../../src/crawl/types/fetch_work.ts";

const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount: 100_000 });
const SHARDS = 16;

/** Seen bits with the lower half of the ids seen, so fetches find links of both kinds. */
function halfSeen(): Uint32Array {
  const seen = createSeenBits(corpus);
  seen.fill(0xffffffff, 0, seen.length >> 1);
  return seen;
}

/** Batch `index` of `count` reachable assets, picked by hash, at a depth of its own. */
function batchOf(index: number, count: number): BatchUrls {
  const { reachable } = corpus.layout;
  return {
    count,
    numbers: Uint32Array.from({ length: count }, (_, i) => mix32(index * 1_000 + i) % reachable),
    codes: new Uint8Array(count).fill(ASSET_CODE),
    depths: new Uint8Array(count).fill(index % 5),
  };
}

/** A batch's part of a result, in plain values: its totals, and its links from the two streams. */
function partOf({ result, batch, first }: BatchWork, count: number): unknown {
  const [outcomes, reasons] = [OUTCOMES.length, SKIP_REASONS.length];
  const linkFrom = first === 0 ? 0 : result.linkEnd[first - 1];
  const seenFrom = first === 0 ? 0 : result.seenEnd[first - 1];
  const linkTo = result.linkEnd[first + count - 1];
  const seenTo = result.seenEnd[first + count - 1];
  return {
    outcomes: Array.from(result.outcomes.subarray(outcomes * batch, outcomes * (batch + 1))),
    skips: Array.from(result.skips.subarray(reasons * batch, reasons * (batch + 1))),
    totals: [
      result.storedOther[batch],
      result.linksFound[batch],
      result.deepestAsset[batch],
      result.bytes[batch],
    ],
    linkEnds: Array.from(result.linkEnd.subarray(first, first + count), (end) => end - linkFrom),
    seenEnds: Array.from(result.seenEnd.subarray(first, first + count), (end) => end - seenFrom),
    links: Array.from(result.linkNumber.subarray(linkFrom, linkTo)),
    codes: Array.from(result.linkCode.subarray(linkFrom, linkTo)),
    seen: Array.from(result.seenShard.subarray(seenFrom, seenTo)),
  };
}

/**
 * Run `use` with a loop thread's side of a ring that `threads` fetch threads serve, every URL
 * also fetched by text, and stop the threads after it.
 */
function withRing(threads: number, use: (ring: RingFetch, seen: Uint32Array) => void): void {
  const seen = halfSeen();
  const share = createFetchShare(corpus);
  const work = createFetchWork();
  const setup: FetchThreadSetup = {
    corpus: corpus.config,
    rules: DEFAULT_RULES,
    sampleShare: 1,
    seen,
    shards: SHARDS,
    shares: [share],
    work,
  };
  const workers = Array.from({ length: threads }, () => {
    const worker = new Worker(
      new URL("../../src/crawl/fetch_ring_worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.postMessage(setup);
    return worker;
  });
  try {
    use(new RingFetch(share, work), seen);
  } finally {
    closeFetchWork(work);
    workers.forEach((worker) => worker.terminate());
  }
}

/** What a fetch on this thread finds for a batch, with the same seen bits. */
function inline(seen: Uint32Array, urls: BatchUrls): unknown {
  const ctx = createContext(corpus, DEFAULT_RULES, "ids", 1, { seen, shards: SHARDS });
  return partOf({ result: fetchGroup(ctx, requestFor(urls)), batch: 0, first: 0 }, urls.count);
}

Deno.test("fetch threads give each batch what a fetch on the loop's thread gives, in any order of asking", () => {
  withRing(2, (ring, seen) => {
    // 40 batches of 1 to 64 URLs: several groups, the last one still open when asked for.
    const batches = Array.from({ length: 40 }, (_, index) => batchOf(index, 1 + (index * 37) % 64));
    batches.forEach((urls, id) => ring.submit(id, urls));
    const order = batches.map((_, id) => id).reverse();
    order.forEach((id) => {
      const taken = ring.take(id);
      deepStrictEqual(partOf(taken, batches[id].count), inline(seen, batches[id]), `batch ${id}`);
      strictEqual(ring.take(id).result, taken.result, "the same result each time");
      ring.release(id);
    });
    const urls = batches.reduce((sum, batch) => sum + batch.count, 0);
    deepStrictEqual(ring.totals, { sampled: urls, mismatches: 0 }, "every URL also by text");
  });
});

Deno.test("with more groups out than slots, the loop thread waits and still gets every result", () => {
  withRing(1, (ring, seen) => {
    // 70 full groups against 64 slots: a submit past the last free slot waits for a result.
    const batches = Array.from({ length: 70 }, (_, index) => batchOf(index, GROUP_URLS));
    batches.forEach((urls, id) => ring.submit(id, urls));
    ring.flush();
    strictEqual(ring.waits > 0, true, `waits: ${ring.waits}`);
    [0, 33, 69].forEach((id) =>
      deepStrictEqual(partOf(ring.take(id), GROUP_URLS), inline(seen, batches[id]), `batch ${id}`)
    );
  });
});

Deno.test("a result nobody holds any more is dropped when it comes back, and its slot is free again", () => {
  withRing(1, (ring, seen) => {
    const first = batchOf(1, 20);
    ring.submit(0, first);
    ring.flush();
    ring.release(0);
    // Far more groups than slots go through, so the released group's slot came back.
    const batches = Array.from({ length: 80 }, (_, index) => batchOf(index + 2, GROUP_URLS));
    batches.forEach((urls, i) => {
      ring.submit(i + 1, urls);
      deepStrictEqual(partOf(ring.take(i + 1), GROUP_URLS), inline(seen, urls), `batch ${i + 1}`);
      ring.release(i + 1);
    });
    ring.release(0);
    ring.drain();
    strictEqual(ring.held, 0, "nothing is kept for a batch nobody holds");
  });
});

Deno.test("a batch larger than a group is refused", () => {
  const ring = new RingFetch(createFetchShare(corpus), createFetchWork());
  throws(() => ring.submit(0, batchOf(0, GROUP_URLS + 1)), /larger than a group/);
});
