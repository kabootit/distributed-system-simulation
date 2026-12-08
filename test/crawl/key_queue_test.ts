import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { CHUNK_KEYS, ChunkPool, KeyQueue } from "../../src/crawl/key_queue.ts";

/** Take `count` keys off a queue, as [number, code] pairs. */
function take(queue: KeyQueue, count: number): [number, number][] {
  const numbers = new Uint32Array(count);
  const codes = new Uint8Array(count);
  Array.from({ length: count }, (_, i) => queue.shiftInto(numbers, codes, i));
  return Array.from(numbers, (number, i): [number, number] => [number, codes[i]]);
}

const key = (i: number): [number, number] => [3_000_000_000 + i, i % 80];

Deno.test("keys come out in the order they went in, across many chunks", () => {
  const queue = new KeyQueue(new ChunkPool());
  const count = 70 * CHUNK_KEYS + 17;
  const keys = Array.from({ length: count }, (_, i) => key(i));
  keys.forEach(([number, code]) => queue.push(number, code));
  strictEqual(queue.length, count);
  deepStrictEqual(take(queue, count), keys);
  strictEqual(queue.length, 0);
});

Deno.test("pushes and takes may alternate, and an emptied queue starts again", () => {
  const queue = new KeyQueue(new ChunkPool());
  const plain: [number, number][] = [];
  const taken: [number, number][] = [];
  const expected: [number, number][] = [];
  // 300 rounds: push a varying number of keys, then take about half of what is queued.
  Array.from({ length: 300 }, (_, round) => round).forEach((round) => {
    Array.from({ length: 1 + (round * 37) % 900 }, (_, i) => key(round * 1_000 + i))
      .forEach((k) => {
        queue.push(k[0], k[1]);
        plain.push(k);
      });
    const count = round % 10 === 9 ? plain.length : Math.floor(plain.length / 2);
    taken.push(...take(queue, count));
    expected.push(...plain.splice(0, count));
  });
  deepStrictEqual(taken, expected);
  strictEqual(queue.length, plain.length);
});

Deno.test("queues that share a pool keep their own keys while chunks pass between them", () => {
  const pool = new ChunkPool();
  const a = new KeyQueue(pool);
  const b = new KeyQueue(pool);
  const first = Array.from({ length: 3 * CHUNK_KEYS }, (_, i) => key(i));
  first.forEach(([number, code]) => a.push(number, code));
  deepStrictEqual(take(a, first.length), first);
  // b now fills chunks a gave back, then a takes more while b still holds its keys.
  const second = Array.from({ length: 2 * CHUNK_KEYS + 5 }, (_, i) => key(10_000 + i));
  const third = Array.from({ length: CHUNK_KEYS + 9 }, (_, i) => key(20_000 + i));
  second.forEach(([number, code]) => b.push(number, code));
  third.forEach(([number, code]) => a.push(number, code));
  deepStrictEqual([take(b, second.length), take(a, third.length)], [second, third]);
});
