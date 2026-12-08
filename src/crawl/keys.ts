/**
 * Compact URL keys (ADR-0008): every canonical URL as two small numbers and no text. An asset's
 * canonical URL is its id under code 0. Each other shape website.com emits is a code for the
 * shape and the number its path carries. The mapping is exact and reversible: a path gets a key
 * only when the key writes the same path back, so two URLs never share one, and a URL of no known
 * shape gets none here (the frontier keeps such a URL's text in a table).
 *
 * A key travels as its two parts, `number` (32 bits) and `code` (7 bits), or as one number,
 * `code × 2^32 + number`.
 */
import { canonicalPath, ORIGIN } from "../corpus/assets.ts";
import { mix32 } from "../corpus/hash.ts";
import type { Corpus } from "../corpus/types/assets.ts";
import type { KeyPattern, PatternName } from "./types/keys.ts";

const TWO_32 = 2 ** 32;

/** Second numbers a pattern can carry: a code is `pattern × SUBS + sub`. */
export const SUBS = 8;

/** Each pattern's index; a key's code is that index times `SUBS`, plus the second number. */
export const PATTERN: Record<PatternName, number> = {
  asset: 0,
  missing: 1,
  gone: 2,
  error: 3,
  redirect: 4,
  offDomain: 5,
  chain: 6,
  loop: 7,
  calendar: 8,
  other: 9,
};

/** The code of a pattern and second number. */
export const codeFor = (pattern: PatternName, sub = 0): number => PATTERN[pattern] * SUBS + sub;

/** The code of an asset's key, and of a URL kept as text. */
export const ASSET_CODE = codeFor("asset");
export const OTHER_CODE = codeFor("other");

/** A key's two parts as one number, and back. */
export const keyFrom = (number: number, code: number): number => code * TWO_32 + number;
export const codeOf = (key: number): number => Math.floor(key / TWO_32);
export const numberOf = (key: number): number => key % TWO_32;

/** Calendar years run from this far below zero, so a year before 0 still gives a whole number. */
const YEAR_BASE = 100_000;

const base36 = (n: number): string => n.toString(36);

/** A pattern whose path is a prefix and one base-36 number. */
const numbered = (name: KeyPattern["name"], prefix: string): KeyPattern => ({
  name,
  match: new RegExp(`^${prefix}([0-9a-z]+)$`),
  parse: (m) => ({ number: parseInt(m[1], 36), sub: 0 }),
  path: (n) => `${prefix}${base36(n)}`,
});

/** website.com's non-asset URL shapes (src/corpus/server.ts answers each). */
const PATTERNS: KeyPattern[] = [
  numbered("missing", "/missing/"),
  numbered("gone", "/gone/"),
  numbered("error", "/error/"),
  numbered("redirect", "/r/"),
  numbered("offDomain", "/ro/"),
  {
    name: "chain",
    match: /^\/rc\/(\d+)\/([0-9a-z]+)$/,
    parse: (m) => ({ number: parseInt(m[2], 36), sub: Number(m[1]) }),
    path: (n, sub) => `/rc/${sub}/${base36(n)}`,
  },
  {
    name: "loop",
    match: /^\/rl\/([0-9a-z]+)\/(\d+)$/,
    parse: (m) => ({ number: parseInt(m[1], 36), sub: Number(m[2]) }),
    path: (n, sub) => `/rl/${base36(n)}/${sub}`,
  },
  {
    name: "calendar",
    match: /^\/calendar\/(-?\d+)-(\d+)$/,
    parse: (m) => ({ number: (Number(m[1]) + YEAR_BASE) * 12 + Number(m[2]) - 1, sub: 0 }),
    path: (n) => `/calendar/${Math.floor(n / 12) - YEAR_BASE}-${n % 12 + 1}`,
  },
];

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

/** A path's key under one pattern, if the pattern writes the same path back. */
function keyUnder(pattern: KeyPattern, path: string): number | undefined {
  const match = path.match(pattern.match);
  if (match === null) return undefined;
  const { number, sub } = pattern.parse(match);
  const fits = Number.isInteger(number) && number >= 0 && number < TWO_32 &&
    Number.isInteger(sub) && sub >= 0 && sub < SUBS;
  return fits && pattern.path(number, sub) === path
    ? keyFrom(number, codeFor(pattern.name, sub))
    : undefined;
}

/** The key of a canonical path, or undefined for a path of no known shape. */
export function keyOfPath(corpus: Corpus, path: string): number | undefined {
  return assetIdOf(corpus, path) ??
    PATTERNS.values().map((pattern) => keyUnder(pattern, path)).find((key) => key !== undefined);
}

/** The key of a canonical URL on website.com, or undefined. */
export function keyOfUrl(corpus: Corpus, url: string): number | undefined {
  return url.startsWith(ORIGIN) ? keyOfPath(corpus, url.slice(ORIGIN.length)) : undefined;
}

/** The path a key stands for; undefined for a key whose URL the frontier keeps as text. */
export function pathOfKey(corpus: Corpus, number: number, code: number): string | undefined {
  if (code === ASSET_CODE) return canonicalPath(corpus, number);
  const pattern = PATTERNS[Math.floor(code / SUBS) - 1];
  return pattern?.path(number, code % SUBS);
}

/** The shard that owns a key: a hash of the key, and so of the URL. */
export function shardOfKey(number: number, code: number, shards: number): number {
  return mix32(code === ASSET_CODE ? number : number ^ Math.imul(code, 0x9e3779b1)) % shards;
}
