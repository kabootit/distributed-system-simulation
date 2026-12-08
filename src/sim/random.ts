/**
 * Seeded randomness for the simulation (ADR-0002): xoshiro128** streams, one per purpose, and the
 * samplers churn and storage draw from. Everything is deterministic for a given seed.
 */
import type { RandomStream, StreamName } from "./types/random.ts";

const TWO_32 = 2 ** 32;

/** Rotate a 32-bit value left by k bits. */
const rotl = (x: number, k: number): number => (x << k) | (x >>> (32 - k));

/** SplitMix32: expands one 32-bit seed into well-mixed words for a generator's state. */
export function splitmix32(seed: number): () => number {
  let a = seed | 0;
  return (): number => {
    a = (a + 0x9e3779b9) | 0;
    let z = a;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) >>> 0;
  };
}

/**
 * One step of xoshiro128** over a four-word state, in place; returns the next 32-bit output.
 * Exposed so a test can check it against values worked out by hand.
 */
export function xoshiro128ss(s: Uint32Array): number {
  const result = Math.imul(rotl(Math.imul(s[1], 5), 7), 9) >>> 0;
  const t = s[1] << 9;
  s[2] ^= s[0];
  s[3] ^= s[1];
  s[1] ^= s[2];
  s[0] ^= s[3];
  s[2] ^= t;
  s[3] = rotl(s[3], 11);
  return result;
}

/** FNV-1a over a name, so each stream's seed depends on its purpose. */
function nameHash(name: string): number {
  return [...name].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193), 0x811c9dc5) >>> 0;
}

/**
 * The stream for one purpose, derived from the run seed. `index` gives one stream of that
 * purpose to each of several parts of the system (a frontier shard, say), so that a part's
 * draws do not depend on what the other parts draw; index 0 is the purpose's plain stream.
 */
export function createStream(seed: number, name: StreamName, index = 0): RandomStream {
  const mix = splitmix32((seed ^ nameHash(name) ^ Math.imul(index, 0x9e3779b1)) | 0);
  const state = Uint32Array.from({ length: 4 }, mix);
  return { next: (): number => xoshiro128ss(state) / TWO_32 };
}

/** An exponential sample with the given mean. */
export function exponential(stream: RandomStream, mean: number): number {
  return -mean * Math.log(1 - stream.next());
}

/** A standard normal sample, by the Box-Muller transform. */
export function standardNormal(stream: RandomStream): number {
  const radius = Math.sqrt(-2 * Math.log(1 - stream.next()));
  return radius * Math.cos(2 * Math.PI * stream.next());
}

/**
 * A lognormal sample with the given mean and sigma (the spread of its logarithm). The median is
 * mean × exp(-sigma²/2), so the mean stays fixed whatever the spread.
 */
export function lognormal(stream: RandomStream, mean: number, sigma: number): number {
  return mean * Math.exp(sigma * standardNormal(stream) - (sigma * sigma) / 2);
}
