/**
 * The frontier and seen-set (ADR-0005): shards by hash of the canonical URL, each with its pending
 * URLs by link depth and the state of every URL it has seen. The shards hold the crawl's recursion
 * as data: a pending URL is a call not yet made.
 */
import { canonicalPath, ORIGIN } from "../corpus/assets.ts";
import { mix32 } from "../corpus/hash.ts";
import type { Corpus } from "../corpus/types/assets.ts";
import type { Frontier, Shard, UrlState } from "./types/frontier.ts";

/** A URL state's code in the state arrays' low two bits. */
const STATE: Record<UrlState, number> = { unseen: 0, pending: 1, leased: 2, done: 3 };
const STATE_MASK = 3;

/** Set once any worker has fetched the URL, so a second fetch counts as a duplicate. */
const FETCHED = 4;

/** An empty frontier of `shardCount` shards. */
export function createFrontier(corpus: Corpus, shardCount: number): Frontier {
  return {
    corpus,
    shards: Array.from({ length: shardCount }, (): Shard => ({
      pending: [],
      cursor: [],
      pendingCount: 0,
      leasedCount: 0,
      received: 0,
      done: 0,
    })),
    assetState: new Uint8Array(corpus.layout.assetCount),
    otherUrls: [],
    otherKeys: new Map(),
    otherState: [],
    pendingNow: 0,
    pendingPeak: 0,
  };
}

/** The asset id a canonical path names, if it is exactly that asset's canonical path. */
export function assetIdOf(corpus: Corpus, path: string): number | undefined {
  if (path === "/") return 0;
  const text = path.startsWith("/p/")
    ? path.slice(3)
    : path.startsWith("/a/")
    ? path.slice(path.indexOf("/", 3) + 1, path.lastIndexOf("."))
    : "";
  const id = parseInt(text, 36);
  return id > 0 && id < corpus.layout.assetCount && canonicalPath(corpus, id) === path
    ? id
    : undefined;
}

/**
 * The key of a canonical URL. Only an asset's own canonical URL gets the asset's id; every other
 * URL, a lookalike included, gets a key of its own, so two URLs never share one.
 */
export function keyOf(frontier: Frontier, url: string): number {
  const id = assetIdOf(frontier.corpus, url.slice(ORIGIN.length));
  if (id !== undefined) return id;
  const known = frontier.otherKeys.get(url);
  if (known !== undefined) return known;
  const key = frontier.corpus.layout.assetCount + frontier.otherUrls.length;
  frontier.otherUrls.push(url);
  frontier.otherState.push(STATE.unseen);
  frontier.otherKeys.set(url, key);
  return key;
}

/** The canonical URL of a key. */
export function urlOf(frontier: Frontier, key: number): string {
  const assets = frontier.corpus.layout.assetCount;
  return key < assets
    ? ORIGIN + canonicalPath(frontier.corpus, key)
    : frontier.otherUrls[key - assets];
}

/** The shard that owns a key. */
export function shardOf(frontier: Frontier, key: number): number {
  return mix32(key) % frontier.shards.length;
}

/** A key's stored byte: its state and fetched flag. */
function read(frontier: Frontier, key: number): number {
  const assets = frontier.corpus.layout.assetCount;
  return key < assets ? frontier.assetState[key] : frontier.otherState[key - assets];
}

function write(frontier: Frontier, key: number, value: number): void {
  const assets = frontier.corpus.layout.assetCount;
  if (key < assets) frontier.assetState[key] = value;
  else frontier.otherState[key - assets] = value;
}

/** Move a key to a state, keeping its fetched flag. */
function setState(frontier: Frontier, key: number, state: UrlState): void {
  write(frontier, key, (read(frontier, key) & ~STATE_MASK) | STATE[state]);
}

/** Whether a key is in a state. */
export function isIn(frontier: Frontier, key: number, state: UrlState): boolean {
  return (read(frontier, key) & STATE_MASK) === STATE[state];
}

/** Put a key on its shard's queue for a depth. */
function enqueue(frontier: Frontier, shard: Shard, key: number, depth: number): void {
  while (shard.pending.length <= depth) {
    shard.pending.push([]);
    shard.cursor.push(0);
  }
  shard.pending[depth].push(key);
  shard.pendingCount++;
  frontier.pendingNow++;
  frontier.pendingPeak = Math.max(frontier.pendingPeak, frontier.pendingNow);
  setState(frontier, key, "pending");
}

/**
 * A link arrives at its shard. A URL not seen before joins the pending queue of its depth; one
 * already seen changes nothing. Returns whether it was new.
 */
export function offer(frontier: Frontier, key: number, depth: number): boolean {
  const shard = frontier.shards[shardOf(frontier, key)];
  shard.received++;
  if (!isIn(frontier, key, "unseen")) return false;
  enqueue(frontier, shard, key, depth);
  return true;
}

/**
 * Lease up to `max` of a shard's pending URLs, shallowest first, into `keys` and `depths`.
 * Returns how many it leased.
 */
export function lease(
  frontier: Frontier,
  shardIndex: number,
  max: number,
  keys: number[],
  depths: number[],
): number {
  const shard = frontier.shards[shardIndex];
  // A loop: it drains queues in depth order until the batch is full.
  for (let depth = 0; depth < shard.pending.length && keys.length < max; depth++) {
    const queue = shard.pending[depth];
    while (shard.cursor[depth] < queue.length && keys.length < max) {
      const key = queue[shard.cursor[depth]++];
      keys.push(key);
      depths.push(depth);
      setState(frontier, key, "leased");
    }
    // A drained queue gives its memory back.
    if (shard.cursor[depth] === queue.length && queue.length > 0) {
      shard.pending[depth] = [];
      shard.cursor[depth] = 0;
    }
  }
  shard.pendingCount -= keys.length;
  shard.leasedCount += keys.length;
  frontier.pendingNow -= keys.length;
  return keys.length;
}

/** A leased URL is done. */
export function finish(frontier: Frontier, shardIndex: number, key: number): void {
  const shard = frontier.shards[shardIndex];
  shard.leasedCount--;
  shard.done++;
  setState(frontier, key, "done");
}

/** A leased URL goes back to pending, because its batch's lease ran out. */
export function requeue(frontier: Frontier, shardIndex: number, key: number, depth: number): void {
  const shard = frontier.shards[shardIndex];
  shard.leasedCount--;
  enqueue(frontier, shard, key, depth);
}

/** Record a fetch of a key; returns whether some worker had fetched it before. */
export function markFetched(frontier: Frontier, key: number): boolean {
  const value = read(frontier, key);
  write(frontier, key, value | FETCHED);
  return (value & FETCHED) !== 0;
}
