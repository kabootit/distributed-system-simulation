import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mix32 } from "../../src/corpus/hash.ts";
import { KeySet } from "../../src/crawl/key_set.ts";

/** 20,000 keys with many repeats: numbers from a hash, over three codes. */
const KEYS: [number, number][] = Array.from(
  { length: 20_000 },
  (_, i): [number, number] => [mix32(i) % 6_000, 8 + 8 * (mix32(i ^ 0x5bd1e995) % 3)],
);
const name = ([number, code]: [number, number]): string => `${code}:${number}`;

Deno.test("the set says new or seen exactly as a set of strings does, growing from a small start", () => {
  const set = new KeySet(4);
  const plain = new Set<string>();
  const disagreements = KEYS.filter((key) => {
    const fresh = !plain.has(name(key));
    plain.add(name(key));
    return set.add(key[0], key[1]) !== fresh;
  });
  deepStrictEqual(disagreements, []);
  strictEqual(set.size, plain.size);
  strictEqual(plain.size > 10_000, true, `${plain.size} distinct keys`);
  strictEqual(KEYS.every(([number, code]) => set.has(number, code)), true);
  strictEqual(set.has(6_001, 8) || set.has(5, 32), false, "a key never added is not in the set");
});

Deno.test("a number is a different key under each code, and every key survives growth", () => {
  const set = new KeySet(4);
  const codes = [8, 16, 127];
  deepStrictEqual(codes.map((code) => set.add(7, code)), [true, true, true]);
  deepStrictEqual(codes.map((code) => set.add(7, code)), [false, false, false]);
  strictEqual(set.has(7, 9), false);
  const bytesBefore = set.bytes;
  KEYS.forEach(([number, code]) => set.add(number, code));
  strictEqual(set.bytes > 100 * bytesBefore, true, "the set grew");
  strictEqual(codes.every((code) => set.has(7, code)), true);
});
