/**
 * Read availability by proxy (ADR-0004). A placeholder placement puts a chunk's copies on distinct
 * nodes drawn by hash, so holders are computed and never stored (implicit state). Three ways count
 * the chunks whose k holders are all offline at one instant: a scan of every chunk, a uniform
 * sample, and the exact probability. The placement ADR replaces the placement; the counting stays.
 */
import { hashPrefix, hashSlot, unit } from "../corpus/hash.ts";
import type { UnreadableCounts } from "./types/availability.ts";

/** The largest replication factor one scan counts. */
export const MAX_REPLICAS = 10;

/** Salts apart from the corpus's own, so holder and sample draws never repeat a corpus draw. */
const HOLDER_SALT = 0x686f6c64;
const SAMPLE_SALT = 0x73616d70;

/** The node of a chunk's `slot`th holder draw; a draw that repeats an earlier node is skipped. */
export function holderDraw(seed: number, chunk: number, slot: number, nodes: number): number {
  return hashSlot(hashPrefix(seed, chunk, HOLDER_SALT), slot) % nodes;
}

/**
 * How many of a chunk's distinct holders, in draw order, are offline before the first online one,
 * up to `max`. The chunk is unreadable at replication factor k exactly when this is at least k.
 * Only offline holders go into `seen`: once a draw lands online, counting stops, so a repeat can
 * only repeat an offline node. Hot path: one hash per draw, about 1.1 draws per chunk at f = 0.1.
 */
export function leadingOffline(
  online: Uint8Array,
  prefix: number,
  max: number,
  seen: Int32Array,
): number {
  const nodes = online.length;
  let found = 0;
  for (let slot = 0; found < max; slot++) {
    const node = hashSlot(prefix, slot) % nodes;
    if (online[node] === 1) return found;
    let repeat = false;
    for (let i = 0; i < found && !repeat; i++) repeat = seen[i] === node;
    if (!repeat) seen[found++] = node;
  }
  return found;
}

/** Counts by leading offline holders, turned into counts of at least k, for each k. */
function atLeast(byLeading: Float64Array): Float64Array {
  return byLeading.map((_, k) => byLeading.subarray(k).reduce((a, b) => a + b, 0));
}

/** Count unreadable chunks over `trials` chunk ids, `chunkAt(i)` naming the ith, for each k. */
function countUnreadable(
  online: Uint8Array,
  seed: number,
  trials: number,
  chunkAt: (i: number) => number,
  max: number,
): UnreadableCounts {
  const top = Math.min(max, online.length);
  const byLeading = new Float64Array(top + 1);
  const seen = new Int32Array(top);
  // A measured hot loop (ADR-0004): one iteration per chunk, 10^9 at the target scale.
  for (let i = 0; i < trials; i++) {
    byLeading[leadingOffline(online, hashPrefix(seed, chunkAt(i), HOLDER_SALT), top, seen)]++;
  }
  return { chunks: trials, atLeast: atLeast(byLeading) };
}

/** Count the unreadable chunks among the ids [0, chunks), for every k up to `max`, in one pass. */
export function scanUnreadable(
  online: Uint8Array,
  seed: number,
  chunks: number,
  max = MAX_REPLICAS,
): UnreadableCounts {
  return countUnreadable(online, seed, chunks, (i) => i, max);
}

/** The same counts over `samples` chunk ids drawn uniformly from [0, chunks). */
export function sampleUnreadable(
  online: Uint8Array,
  seed: number,
  chunks: number,
  samples: number,
  sampleSeed: number,
  max = MAX_REPLICAS,
): UnreadableCounts {
  const chunkAt = (i: number): number => Math.floor(unit(sampleSeed, i, SAMPLE_SALT) * chunks);
  return countUnreadable(online, seed, samples, chunkAt, max);
}

/**
 * The exact chance that k distinct holders, drawn uniformly from `nodes` nodes of which `offline`
 * are offline, are all offline: (offline / nodes) × ((offline - 1) / (nodes - 1)) × ...
 */
export function exactUnreadable(offline: number, nodes: number, k: number): number {
  return Array.from({ length: k }, (_, i) => Math.max(0, offline - i) / (nodes - i))
    .reduce((a, b) => a * b, 1);
}

/** One standard error of a count of `chunks` independent trials, each with chance `p`. */
export function countStandardError(chunks: number, p: number): number {
  return Math.sqrt(chunks * p * (1 - p));
}
