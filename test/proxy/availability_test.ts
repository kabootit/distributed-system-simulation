import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { hashPrefix, hashSlot } from "../../src/corpus/hash.ts";
import {
  countStandardError,
  exactUnreadable,
  holderDraw,
  leadingOffline,
  sampleUnreadable,
  scanUnreadable,
} from "../../src/proxy/availability.ts";

/** Every ordered pick of k distinct items from n, as index lists. */
function* orderedPicks(n: number, k: number, prefix: number[] = []): Generator<number[]> {
  if (prefix.length === k) {
    yield prefix;
    return;
  }
  for (let i = 0; i < n; i++) if (!prefix.includes(i)) yield* orderedPicks(n, k, [...prefix, i]);
}

/** A fleet of `nodes` with a seeded tenth of them offline. */
function fleetOnline(nodes: number): Uint8Array {
  return Uint8Array.from(
    { length: nodes },
    (_, i) => hashSlot(hashPrefix(7, i, 1), 0) % 10 === 0 ? 0 : 1,
  );
}

Deno.test("the exact probability matches counting every ordered pick of distinct holders", () => {
  const nodes = 7;
  const offline = 3;
  for (const k of [1, 2, 3, 4]) {
    const picks = [...orderedPicks(nodes, k)];
    const allOffline = picks.filter((p) => p.every((i) => i < offline)).length;
    const exact = exactUnreadable(offline, nodes, k);
    strictEqual(Math.abs(exact - allOffline / picks.length) < 1e-12, true, `k = ${k}`);
  }
  strictEqual(exactUnreadable(2, 7, 3), 0);
});

Deno.test("holders are distinct: with every node offline, a chunk's first holders are all the nodes", () => {
  const online = new Uint8Array(5);
  const seen = new Int32Array(5);
  strictEqual(leadingOffline(online, hashPrefix(1, 42, 0x686f6c64), 5, seen), 5);
  deepStrictEqual([...seen].sort(), [0, 1, 2, 3, 4]);
});

Deno.test("leading offline holders follow the draw order and stop at the first online one", () => {
  const nodes = 50;
  const chunk = 9;
  const draws = Array.from({ length: 200 }, (_, slot) => holderDraw(1, chunk, slot, nodes));
  const distinct = draws.filter((d, i) => draws.indexOf(d) === i);
  const online = new Uint8Array(nodes).fill(1);
  distinct.slice(0, 2).forEach((d) => (online[d] = 0));
  const seen = new Int32Array(10);
  strictEqual(leadingOffline(online, hashPrefix(1, chunk, 0x686f6c64), 10, seen), 2);
});

Deno.test("scan counts are cumulative in k and start from every chunk", () => {
  const counts = scanUnreadable(fleetOnline(1_000), 1, 100_000);
  strictEqual(counts.atLeast[0], 100_000);
  strictEqual(counts.atLeast.every((c, k) => k === 0 || c <= counts.atLeast[k - 1]), true);
});

Deno.test("scan, sample and exact analysis agree (seed 1, 2,000 nodes, 10^6 chunks, 5 SE)", () => {
  const online = fleetOnline(2_000);
  const offline = online.filter((o) => o === 0).length;
  const chunks = 1_000_000;
  const scan = scanUnreadable(online, 1, chunks);
  const sample = sampleUnreadable(online, 1, chunks, 200_000, 2);
  for (const k of [1, 2, 3, 4]) {
    const p = exactUnreadable(offline, online.length, k);
    for (const counts of [scan, sample]) {
      const gap = Math.abs(counts.atLeast[k] - counts.chunks * p) /
        countStandardError(counts.chunks, p);
      strictEqual(gap <= 5, true, `k = ${k}, ${counts.chunks} chunks: ${gap.toFixed(2)} SE`);
    }
  }
});

Deno.test("the same seed gives the same scan", () => {
  const online = fleetOnline(1_000);
  deepStrictEqual(scanUnreadable(online, 3, 10_000), scanUnreadable(online, 3, 10_000));
});
