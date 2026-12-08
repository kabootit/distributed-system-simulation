/**
 * The frontier and seen-set (ADR-0005, ADR-0008): shards by hash of the URL's key, each with its
 * pending URLs by link depth; and for every URL, whether a link to it has arrived. The shards
 * hold the crawl's recursion as data: a pending URL is a call not yet made.
 */
import { ORIGIN } from "../corpus/assets.ts";
import { mix32 } from "../corpus/hash.ts";
import type { Corpus } from "../corpus/types/assets.ts";
import { ChunkPool, KeyQueue } from "./key_queue.ts";
import { KeySet } from "./key_set.ts";
import { ASSET_CODE, keyFrom, keyOfUrl, OTHER_CODE, pathOfKey, shardOfKey } from "./keys.ts";
import type { Delivery, Frontier, LeasedKeys } from "./types/frontier.ts";

/**
 * Non-asset URLs to make room for, per asset: `measure:crawl` counts 0.48, and the set grows if a
 * corpus has more.
 */
const OTHERS_PER_ASSET = 0.55;

/** Queues a shard has room for, one per link depth: a depth travels as one byte. */
export const QUEUE_DEPTHS = 256;

/** Keys a shard's stage holds before they move to its queues. */
const STAGE_KEYS = 16;

/**
 * In a delivery, the code of a link whose target was already seen when its fetch looked: the
 * link's number is then the shard that owns the target. No key has this code.
 */
export const SEEN_LINK = 0xff;

/** Shared memory for the seen bits of a corpus's assets, one bit per asset id. */
export function createSeenBits(corpus: Corpus): Uint32Array {
  return new Uint32Array(new SharedArrayBuffer(4 * Math.ceil(corpus.layout.assetCount / 32)));
}

/**
 * An empty frontier of `shardCount` shards. A thread that runs only some of the shards passes
 * the seen bits every thread shares, and the share of the corpus's non-asset URLs to expect.
 */
export function createFrontier(
  corpus: Corpus,
  shardCount: number,
  seen: Uint32Array = createSeenBits(corpus),
  share = 1,
): Frontier {
  return {
    corpus,
    shardCount,
    pending: new Float64Array(shardCount),
    leased: new Float64Array(shardCount),
    done: new Float64Array(shardCount),
    received: new Float64Array(shardCount),
    queues: new Array<KeyQueue | undefined>(shardCount * QUEUE_DEPTHS).fill(undefined),
    deepest: new Uint8Array(shardCount),
    staged: new Uint8Array(shardCount),
    stageNumber: new Uint32Array(shardCount * STAGE_KEYS),
    stageCode: new Uint8Array(shardCount * STAGE_KEYS),
    stageDepth: new Uint8Array(shardCount * STAGE_KEYS),
    seen,
    others: new KeySet(Math.ceil(share * OTHERS_PER_ASSET * corpus.layout.assetCount)),
    otherUrls: [],
    otherIndex: new Map(),
    chunks: new ChunkPool(),
    pendingNow: 0,
    pendingPeak: 0,
  };
}

/**
 * The key of a canonical URL, as one number. A URL of no known shape gets a key of its own, in
 * the order first seen, and the frontier keeps its text.
 */
export function keyOf(frontier: Frontier, url: string): number {
  const key = keyOfUrl(frontier.corpus, url);
  if (key !== undefined) return key;
  const known = frontier.otherIndex.get(url);
  if (known !== undefined) return keyFrom(known, OTHER_CODE);
  const index = frontier.otherUrls.length;
  frontier.otherUrls.push(url);
  frontier.otherIndex.set(url, index);
  return keyFrom(index, OTHER_CODE);
}

/** The canonical URL of a key. */
export function urlOf(frontier: Frontier, number: number, code: number): string {
  return code === OTHER_CODE
    ? frontier.otherUrls[number]
    : ORIGIN + pathOfKey(frontier.corpus, number, code);
}

/** The shard that owns a key. */
export function shardOf(frontier: Frontier, number: number, code: number): number {
  return shardOfKey(number, code, frontier.shardCount);
}

/** Whether a link to a key has reached its shard. */
export function hasSeen(frontier: Frontier, number: number, code: number): boolean {
  return code === ASSET_CODE
    ? (frontier.seen[number >>> 5] & (1 << (number & 31))) !== 0
    : frontier.others.has(number, code);
}

/**
 * Move a shard's staged keys to its queues, in the order they arrived, so that each depth's queue
 * holds its keys in arrival order.
 */
function unstage(frontier: Frontier, shardIndex: number): void {
  const { stageNumber, stageCode, stageDepth, queues } = frontier;
  const base = shardIndex * STAGE_KEYS;
  const staged = frontier.staged[shardIndex];
  // A loop: each staged key goes to the queue of its depth, which may be a new one.
  for (let at = base; at < base + staged; at++) {
    const depth = stageDepth[at];
    const queueAt = shardIndex * QUEUE_DEPTHS + depth;
    let queue = queues[queueAt];
    if (queue === undefined) {
      queue = new KeyQueue(frontier.chunks);
      queues[queueAt] = queue;
      if (depth > frontier.deepest[shardIndex]) frontier.deepest[shardIndex] = depth;
    }
    queue.push(stageNumber[at], stageCode[at]);
  }
  frontier.staged[shardIndex] = 0;
}

/**
 * Put a key on its shard's queue for a depth. The key waits first in the shard's stage, a few
 * keys in arrays that every shard shares: a new URL, which lands on a shard picked by a hash,
 * then costs one write to memory the processor keeps close, and a full stage moves to the queues
 * in one go (ADR-0008).
 */
function enqueue(
  frontier: Frontier,
  shardIndex: number,
  number: number,
  code: number,
  depth: number,
): void {
  const staged = frontier.staged[shardIndex];
  const at = shardIndex * STAGE_KEYS + staged;
  frontier.stageNumber[at] = number;
  frontier.stageCode[at] = code;
  frontier.stageDepth[at] = depth;
  frontier.staged[shardIndex] = staged + 1;
  if (staged + 1 === STAGE_KEYS) unstage(frontier, shardIndex);
  frontier.pending[shardIndex]++;
  if (++frontier.pendingNow > frontier.pendingPeak) frontier.pendingPeak = frontier.pendingNow;
}

/**
 * Links arrive at the shards that own their keys: the links from `from` on in the link arrays,
 * URL after URL, for `count` URLs. URL `first + i`'s links end at `ends[first + i]` and arrive
 * at link depth `depths[i] + deeper`; a URL may have none.
 *
 * A URL not seen before joins the pending queue of its depth; one already seen changes nothing
 * but its shard's count of links received. A link whose shard has no owner (`active` 0) is not
 * delivered and waits in `delivery.kept`.
 *
 * A measured hot loop (ADR-0008): every link to deliver passes here, so the loop walks a whole
 * batch's links with no call per URL, and an asset's link takes a few array operations.
 *
 * A seen bit is set with `Atomics.or`: several threads may each run some of the shards, and two
 * of them can set neighbouring bits of one word at once. Reads stay plain, here and in the
 * fetch work: bits are only ever added, so whatever mix of a word's old and new bytes a reader
 * sees, every bit it reads as set was set.
 */
function deliverSpan(
  frontier: Frontier,
  numbers: Uint32Array,
  codes: Uint8Array,
  from: number,
  ends: Uint32Array,
  first: number,
  count: number,
  depths: Uint8Array,
  deeper: number,
  active: Uint8Array,
  delivery: Delivery,
): void {
  const { seen, received, shardCount, others } = frontier;
  const { isTouched, touched } = delivery;
  const to = ends[first + count - 1];
  let delivered = 0;
  let fresh = 0;
  let i = 0;
  let end = ends[first];
  let depth = depths[0] + deeper;
  for (let l = from; l < to; l++) {
    // On to the URL this link belongs to.
    while (l >= end) {
      end = ends[first + ++i];
      depth = depths[i] + deeper;
    }
    const number = numbers[l];
    const code = codes[l];
    const shardIndex = code === ASSET_CODE
      ? mix32(number) % shardCount
      : code === SEEN_LINK
      ? number
      : shardOfKey(number, code, shardCount);
    if (active[shardIndex] === 0) {
      delivery.kept.push(number, code, depth);
      continue;
    }
    delivered++;
    received[shardIndex]++;
    if (code === ASSET_CODE) {
      const word = number >>> 5;
      const bit = 1 << (number & 31);
      if ((seen[word] & bit) !== 0) continue;
      Atomics.or(seen, word, bit);
    } else if (code === SEEN_LINK || !others.add(number, code)) {
      continue;
    }
    fresh++;
    enqueue(frontier, shardIndex, number, code, depth);
    if (isTouched[shardIndex] === 0) {
      isTouched[shardIndex] = 1;
      touched.push(shardIndex);
    }
  }
  delivery.delivered += delivered;
  delivery.fresh += fresh;
}

/** One URL's end and depth, reused, in the layout `deliverSpan` takes. */
const ONE_END = new Uint32Array(1);
const ONE_DEPTH = new Uint8Array(1);

/** Links `from` to `to` of the link arrays arrive at their shards, all at link depth `depth`. */
export function deliverRun(
  frontier: Frontier,
  numbers: Uint32Array,
  codes: Uint8Array,
  from: number,
  to: number,
  depth: number,
  active: Uint8Array,
  delivery: Delivery,
): void {
  ONE_END[0] = to;
  ONE_DEPTH[0] = depth;
  deliverSpan(frontier, numbers, codes, from, ONE_END, 0, 1, ONE_DEPTH, 0, active, delivery);
}

/**
 * A batch's links to deliver arrive: URL `first + i` of a result fetched at depth `depths[i]`,
 * its links ending at `ends[first + i]` in the link arrays, for `count` URLs. Each link arrives
 * one link depth below its URL.
 *
 * Two passes (ADR-0008). A link to a URL not seen before reads memory the processor does not
 * have in its cache, a wait of about 100 ns. The first pass only reads, for every link of the
 * batch, the word or slot the second pass needs; those reads do not depend on each other, so
 * the processor runs many at once. The second pass then delivers the links.
 */
export function deliverLinks(
  frontier: Frontier,
  numbers: Uint32Array,
  codes: Uint8Array,
  ends: Uint32Array,
  first: number,
  count: number,
  depths: Uint8Array,
  active: Uint8Array,
  delivery: Delivery,
): void {
  const from = first === 0 ? 0 : ends[first - 1];
  warm(frontier, numbers, codes, from, ends[first + count - 1], delivery);
  deliverSpan(frontier, numbers, codes, from, ends, first, count, depths, 1, active, delivery);
}

/**
 * Read, for links `from` to `to`, the word or slot their delivery will need, so that the
 * processor has it in its cache by then (see `deliverLinks`).
 */
export function warm(
  frontier: Frontier,
  numbers: Uint32Array,
  codes: Uint8Array,
  from: number,
  to: number,
  delivery: Delivery,
): void {
  const { seen, others } = frontier;
  // A loop: the sum keeps its reads from being optimized away.
  let warmed = 0;
  for (let l = from; l < to; l++) {
    warmed ^= codes[l] === ASSET_CODE ? seen[numbers[l] >>> 5] : others.touch(numbers[l], codes[l]);
  }
  delivery.warmed ^= warmed;
}

/**
 * Links `from` to `to` of a run arrive whose targets were already seen when their fetch looked
 * (src/crawl/fetch_work.ts): each is its shard's number, and only adds to that shard's count of
 * links received. A link whose shard has no owner waits in `delivery.kept`, under `SEEN_LINK`;
 * its depth no longer matters, and is kept as 0.
 */
export function countRun(
  frontier: Frontier,
  shardOfLink: Uint16Array,
  from: number,
  to: number,
  active: Uint8Array,
  delivery: Delivery,
): void {
  const received = frontier.received;
  let delivered = 0;
  // A measured hot loop (ADR-0008): most followed links of a crawl pass here.
  for (let l = from; l < to; l++) {
    const shardIndex = shardOfLink[l];
    if (active[shardIndex] === 0) {
      delivery.kept.push(shardIndex, SEEN_LINK, 0);
      continue;
    }
    delivered++;
    received[shardIndex]++;
  }
  delivery.delivered += delivered;
}

/** A record for deliveries to a frontier of `shardCount` shards. */
export function createDelivery(shardCount: number): Delivery {
  return {
    delivered: 0,
    fresh: 0,
    kept: [],
    touched: [],
    isTouched: new Uint8Array(shardCount),
    warmed: 0,
  };
}

/** A link arrives at the shard that owns its key. Returns whether the URL was new. */
export function offer(frontier: Frontier, number: number, code: number, depth: number): boolean {
  const shardIndex = shardOf(frontier, number, code);
  frontier.received[shardIndex]++;
  if (code === ASSET_CODE) {
    const word = number >>> 5;
    const bit = 1 << (number & 31);
    if ((frontier.seen[word] & bit) !== 0) return false;
    Atomics.or(frontier.seen, word, bit);
  } else if (!frontier.others.add(number, code)) {
    return false;
  }
  enqueue(frontier, shardIndex, number, code, depth);
  return true;
}

/**
 * Lease up to `max` of a shard's pending URLs, shallowest first, into the front of `into`.
 * Returns how many it leased.
 */
export function lease(
  frontier: Frontier,
  shardIndex: number,
  max: number,
  into: LeasedKeys,
): number {
  unstage(frontier, shardIndex);
  const base = shardIndex * QUEUE_DEPTHS;
  const deepest = frontier.deepest[shardIndex];
  // A loop: it drains queues in depth order until the batch is full.
  let count = 0;
  for (let depth = 0; depth <= deepest && count < max; depth++) {
    const queue = frontier.queues[base + depth];
    if (queue === undefined) continue;
    while (queue.length > 0 && count < max) {
      queue.shiftInto(into.numbers, into.codes, count);
      into.depths[count++] = depth;
    }
  }
  frontier.pending[shardIndex] -= count;
  frontier.leased[shardIndex] += count;
  frontier.pendingNow -= count;
  return count;
}

/** `count` leased URLs of a shard are done. */
export function finish(frontier: Frontier, shardIndex: number, count: number): void {
  frontier.leased[shardIndex] -= count;
  frontier.done[shardIndex] += count;
}

/** A leased URL goes back to pending, because its batch's lease ran out. */
export function requeue(
  frontier: Frontier,
  shardIndex: number,
  number: number,
  code: number,
  depth: number,
): void {
  frontier.leased[shardIndex]--;
  enqueue(frontier, shardIndex, number, code, depth);
}
