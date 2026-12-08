import { deepStrictEqual, notDeepStrictEqual, strictEqual } from "node:assert/strict";
import {
  createStream,
  exponential,
  lognormal,
  splitmix32,
  standardNormal,
  xoshiro128ss,
} from "../../src/sim/random.ts";
import type { RandomStream } from "../../src/sim/types/random.ts";

/** Within a relative tolerance. */
const near = (actual: number, expected: number, tolerance: number): void =>
  strictEqual(
    Math.abs(actual - expected) <= tolerance * Math.abs(expected),
    true,
    `${actual} is not within ${tolerance * 100}% of ${expected}`,
  );

/** The mean of `count` draws. */
const meanOf = (count: number, draw: () => number): number =>
  Array.from({ length: count }, draw).reduce((a, b) => a + b, 0) / count;

const SAMPLES = 200_000;

Deno.test("xoshiro128** matches its first outputs from state 1, 2, 3, 4, worked by hand", () => {
  // Step 1: rotl(2 × 5, 7) × 9 = 11520. The state becomes 7, 0, 1026, 12288, so step 2 gives
  // rotl(0, 7) × 9 = 0, and the state 12295, 1029, 1029, 25165824 gives rotl(5145, 7) × 9.
  const state = Uint32Array.of(1, 2, 3, 4);
  deepStrictEqual([xoshiro128ss(state), xoshiro128ss(state), xoshiro128ss(state)], [
    11520,
    0,
    5927040,
  ]);
});

Deno.test("splitmix32 gives distinct 32-bit words", () => {
  const next = splitmix32(1);
  const words = Array.from({ length: 1000 }, next);
  strictEqual(new Set(words).size, 1000);
  strictEqual(words.every((w) => Number.isInteger(w) && w >= 0 && w < 2 ** 32), true);
});

Deno.test("a stream repeats for the same seed and purpose, and differs otherwise", () => {
  const draw = (s: RandomStream): number[] => Array.from({ length: 5 }, () => s.next());
  deepStrictEqual(draw(createStream(1, "churn")), draw(createStream(1, "churn")));
  notDeepStrictEqual(draw(createStream(1, "churn")), draw(createStream(2, "churn")));
  notDeepStrictEqual(draw(createStream(1, "churn")), draw(createStream(1, "storage")));
});

Deno.test("each process of a purpose has its own stream, the same wherever it is made", () => {
  const draw = (s: RandomStream): number[] => Array.from({ length: 5 }, () => s.next());
  const streams = Array.from(
    { length: 1_025 },
    (_, index) => draw(createStream(1, "network", index)),
  );
  strictEqual(new Set(streams.map((draws) => draws.join())).size, 1_025, "no two alike");
  deepStrictEqual(streams[0], draw(createStream(1, "network")), "index 0 is the purpose's own");
  deepStrictEqual(streams[700], draw(createStream(1, "network", 700)));
  notDeepStrictEqual(streams[700], draw(createStream(2, "network", 700)));
  notDeepStrictEqual(streams[700], draw(createStream(1, "churn", 700)));
});

Deno.test("uniform draws stay in [0, 1) with mean 1/2 (seed 1, 200,000 draws, 1%)", () => {
  const s = createStream(1, "churn");
  const draws = Array.from({ length: SAMPLES }, () => s.next());
  strictEqual(draws.every((u) => u >= 0 && u < 1), true);
  near(draws.reduce((a, b) => a + b, 0) / SAMPLES, 0.5, 0.01);
});

Deno.test("exponential samples have the requested mean (seed 1, 200,000 draws, 1%)", () => {
  const s = createStream(1, "churn");
  near(meanOf(SAMPLES, () => exponential(s, 4)), 4, 0.01);
});

Deno.test("standard normal samples have mean 0 and variance 1 (seed 1, 200,000 draws)", () => {
  const s = createStream(1, "network");
  const draws = Array.from({ length: SAMPLES }, () => standardNormal(s));
  const mean = draws.reduce((a, b) => a + b, 0) / SAMPLES;
  strictEqual(Math.abs(mean) < 0.01, true, `mean ${mean}`);
  near(draws.reduce((a, b) => a + b * b, 0) / SAMPLES, 1, 0.01);
});

Deno.test("lognormal samples keep the requested mean whatever the spread (seed 1, 3%)", () => {
  // The mean of a lognormal converges slowly at sigma 1.5, so the tolerance is wider.
  const s = createStream(1, "churn");
  near(meanOf(SAMPLES, () => lognormal(s, 4, 0.5)), 4, 0.01);
  near(meanOf(SAMPLES, () => lognormal(s, 4, 1.5)), 4, 0.03);
});

Deno.test("lognormal samples have median mean × exp(-sigma²/2) (seed 1, 2%)", () => {
  const s = createStream(1, "churn");
  const draws = Array.from({ length: SAMPLES }, () => lognormal(s, 4, 1.5)).sort((a, b) => a - b);
  near(draws[SAMPLES / 2], 4 * Math.exp(-1.125), 0.02);
});
