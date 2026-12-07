/**
 * The corpus's counter-based randomness (ADR-0003): a stateless hash of (seed, id, salt), so any
 * property of any asset comes from a few integer operations, in any order, with nothing stored.
 */
import type { Salt } from "./types/hash.ts";

const TWO_32 = 2 ** 32;

/** Each property's salt: its position in a fixed list, so adding a salt never renumbers one. */
export const SALT: Record<Salt, number> = {
  kind: 1,
  duplicate: 2,
  duplicateTarget: 3,
  sizeA: 4,
  sizeB: 5,
  typeMismatch: 6,
  crossLink: 7,
  messCount: 8,
  messGroup: 9,
  messClass: 10,
  messTarget: 11,
  messForm: 12,
};

/** A 32-bit finalizer (lowbias32): every input bit affects every output bit. */
export function mix32(x: number): number {
  let h = x >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * The hash of (seed, id, salt, slot): `slot` tells apart several draws of one property for one id,
 * such as a page's tenth cross-link. `id` and `slot` must stay below 2^32.
 */
export function hash32(seed: number, id: number, salt: number, slot = 0): number {
  return hashSlot(hashPrefix(seed, id, salt), slot);
}

/**
 * The part of `hash32` that does not depend on the slot, so a caller drawing many slots for one id
 * (a chunk's holders) mixes it once.
 */
export function hashPrefix(seed: number, id: number, salt: number): number {
  const h1 = mix32(seed ^ 0x9e3779b9);
  const h2 = mix32(h1 ^ id);
  return mix32(h2 ^ Math.imul(salt, 0x85ebca6b));
}

/** The last step of `hash32`: one slot's hash from the prefix. */
export function hashSlot(prefix: number, slot: number): number {
  return mix32(prefix ^ Math.imul(slot + 1, 0xc2b2ae35));
}

/** A uniform number in [0, 1) from the hash. */
export function unit(seed: number, id: number, salt: number, slot = 0): number {
  return hash32(seed, id, salt, slot) / TWO_32;
}

/**
 * An integer in [lo, hi), log-uniform: the chance of lo + k falls off as 1 / (k + 1), so the low
 * end of the range draws most picks (a Zipf-like skew with exponent 1).
 */
export function logUniform(u: number, lo: number, hi: number): number {
  return lo + Math.min(hi - lo - 1, Math.floor((hi - lo + 1) ** u) - 1);
}

/** A standard normal value from two uniforms, by the Box-Muller transform. */
export function normalFrom(u1: number, u2: number): number {
  return Math.sqrt(-2 * Math.log(1 - u1)) * Math.cos(2 * Math.PI * u2);
}
