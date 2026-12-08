import { deepStrictEqual, strictEqual } from "node:assert/strict";
import {
  DELAY_FLOOR,
  DELAY_MEDIAN,
  delayFrom,
  MessagePool,
  networkDelay,
  totalDelay,
} from "../../src/sim/network.ts";
import { createStream } from "../../src/sim/random.ts";
import type { RandomStream } from "../../src/sim/types/random.ts";

Deno.test("delays are positive with a median near 50 ms (seed 1, 100,000 draws, 2%)", () => {
  const stream = createStream(1, "network");
  const delays = Array.from({ length: 100_000 }, () => networkDelay(stream)).sort((a, b) => a - b);
  strictEqual(delays[0] > 0, true);
  const median = delays[50_000];
  strictEqual(Math.abs(median - DELAY_MEDIAN) / DELAY_MEDIAN < 0.02, true, `median ${median}`);
});

Deno.test("no delay comes out below the 5 ms floor, however the draw falls", () => {
  strictEqual(DELAY_FLOOR, 5_000);
  // The far lower tail: uniform numbers that put a delay many spreads below the median.
  const low = [0.5, 0.49, 0.51].map((u2) => delayFrom(1 - 1e-12, u2));
  deepStrictEqual(low, [DELAY_FLOOR, DELAY_FLOOR, DELAY_FLOOR], "the floor holds a low draw up");
  strictEqual(delayFrom(0.5, 0.25) > 45_000 && delayFrom(0.5, 0.25) < 55_000, true, "the median");
  const grid = Array.from({ length: 10_000 }, (_, i) => delayFrom((i % 100) / 100, i / 10_000));
  strictEqual(grid.every((delay) => delay >= DELAY_FLOOR), true);
  // A stand-in stream whose pairs of draws put every delay far below the median.
  const draws = [1 - 1e-12, 0.5];
  let at = 0;
  const lowest: RandomStream = { next: (): number => draws[at++ % 2] };
  strictEqual(networkDelay(lowest), DELAY_FLOOR);
  strictEqual(totalDelay(lowest, 1), DELAY_FLOOR, "a total of one is one delay");
  strictEqual(totalDelay(lowest, 64) >= 64 * DELAY_FLOOR, true, "a total keeps each part's floor");
});

Deno.test("one draw for a total of delays matches summed delays in mean, spread and deciles (seed 1, 40,000 totals of 2, 32 and 128; 1%, 5%, 2%)", () => {
  const stream = createStream(1, "network");
  const draws = 40_000;
  const summary = (values: number[]): number[] => {
    const sorted = values.toSorted((a, b) => a - b);
    const mean = sorted.reduce((sum, v) => sum + v, 0) / draws;
    const spread = Math.sqrt(sorted.reduce((sum, v) => sum + (v - mean) ** 2, 0) / draws);
    return [mean, spread, sorted[draws / 10], sorted[draws / 2], sorted[9 * draws / 10]];
  };
  const tolerance = [0.01, 0.05, 0.02, 0.02, 0.02];
  for (const count of [2, 32, 128]) {
    const summed = summary(Array.from(
      { length: draws },
      () => Array.from({ length: count }, () => networkDelay(stream)).reduce((a, b) => a + b),
    ));
    const drawn = summary(Array.from({ length: draws }, () => totalDelay(stream, count)));
    const off = drawn.map((value, i) => Math.abs(value / summed[i] - 1));
    strictEqual(off.every((error, i) => error < tolerance[i]), true, `${count} delays: ${off}`);
  }
});

Deno.test("a pool slot returns what went in, and a released slot is used again", () => {
  const pool = new MessagePool(2);
  const first = pool.put(1, 2, 3);
  const second = pool.put(4, 5, 6);
  deepStrictEqual([pool.a(first), pool.b(first), pool.c(first)], [1, 2, 3]);
  deepStrictEqual([pool.a(second), pool.b(second), pool.c(second)], [4, 5, 6]);
  pool.release(first);
  strictEqual(pool.put(7, 8, 9), first);
  strictEqual(pool.inFlight, 2);
});

Deno.test("the pool grows past its first capacity and keeps what it held", () => {
  const pool = new MessagePool(2);
  const slots = Array.from({ length: 100 }, (_, i) => pool.put(i, 2 * i, 3 * i));
  strictEqual(slots.every((slot, i) => pool.a(slot) === i && pool.c(slot) === 3 * i), true);
  strictEqual(pool.inFlight, 100);
});
