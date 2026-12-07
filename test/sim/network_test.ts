import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { DELAY_MEDIAN, MessagePool, networkDelay } from "../../src/sim/network.ts";
import { createStream } from "../../src/sim/random.ts";

Deno.test("delays are positive with a median near 50 ms (seed 1, 100,000 draws, 2%)", () => {
  const stream = createStream(1, "network");
  const delays = Array.from({ length: 100_000 }, () => networkDelay(stream)).sort((a, b) => a - b);
  strictEqual(delays[0] > 0, true);
  const median = delays[50_000];
  strictEqual(Math.abs(median - DELAY_MEDIAN) / DELAY_MEDIAN < 0.02, true, `median ${median}`);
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
