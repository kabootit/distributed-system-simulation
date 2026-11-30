import { notStrictEqual, strictEqual } from "node:assert/strict";
import { hash32, logUniform, mix32, normalFrom, unit } from "../../src/corpus/hash.ts";

const COUNT = 200_000;

Deno.test("the hash is a pure function of its inputs", () => {
  strictEqual(hash32(1, 42, 3, 7), hash32(1, 42, 3, 7));
  strictEqual(mix32(0), 0, "lowbias32 keeps zero at zero");
  notStrictEqual(mix32(1), 1);
});

Deno.test("seed, id, salt and slot each change the hash", () => {
  const base = hash32(1, 42, 3, 7);
  notStrictEqual(hash32(2, 42, 3, 7), base);
  notStrictEqual(hash32(1, 43, 3, 7), base);
  notStrictEqual(hash32(1, 42, 4, 7), base);
  notStrictEqual(hash32(1, 42, 3, 8), base);
});

Deno.test("unit values stay in [0, 1) with mean 1/2 (seed 1, 200,000 ids, 1%)", () => {
  const values = Array.from({ length: COUNT }, (_, id) => unit(1, id, 1));
  strictEqual(values.every((u) => u >= 0 && u < 1), true);
  const mean = values.reduce((a, b) => a + b, 0) / COUNT;
  strictEqual(Math.abs(mean - 0.5) < 0.005, true, `mean ${mean}`);
});

Deno.test("log-uniform draws stay in range and favor the low end", () => {
  const draws = Array.from({ length: COUNT }, (_, id) => logUniform(unit(1, id, 2), 0, 1_000_000));
  strictEqual(draws.every((d) => Number.isInteger(d) && d >= 0 && d < 1_000_000), true);
  // Half the probability mass sits below sqrt(1,000,001) - 1, about 999.
  const low = draws.filter((d) => d < 1_000).length / COUNT;
  strictEqual(Math.abs(low - 0.5) < 0.01, true, `share below 1,000: ${low}`);
  strictEqual(logUniform(0, 5, 10), 5);
  strictEqual(logUniform(0.999999, 5, 10), 9);
});

Deno.test("normal values have mean 0 and variance 1 (seed 1, 200,000 ids)", () => {
  const z = Array.from({ length: COUNT }, (_, id) => normalFrom(unit(1, id, 3), unit(1, id, 4)));
  const mean = z.reduce((a, b) => a + b, 0) / COUNT;
  const variance = z.reduce((a, b) => a + b * b, 0) / COUNT - mean * mean;
  strictEqual(Math.abs(mean) < 0.01, true, `mean ${mean}`);
  strictEqual(Math.abs(variance - 1) < 0.01, true, `variance ${variance}`);
});
