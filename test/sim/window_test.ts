import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { DELAY_FLOOR } from "../../src/sim/network.ts";
import { createWindowShare, WINDOW, windowOf, WindowSync } from "../../src/sim/window.ts";

Deno.test("a window is as long as the shortest message delay, so nothing sent in it arrives in it", () => {
  strictEqual(WINDOW, DELAY_FLOOR);
  strictEqual(WINDOW, 5_000);
});

Deno.test("windows start at whole multiples of their length", () => {
  deepStrictEqual(
    [0, 1, 4_999.9, 5_000, 12_345.6, 2.37e9 + 1].map(windowOf),
    [0, 0, 0, 5_000, 10_000, 2.37e9],
  );
});

Deno.test("what each thread publishes before a meeting, every thread reads after it", () => {
  const share = createWindowShare(3);
  const [a, b, c] = [0, 1, 2].map((index) => new WindowSync(share, index));
  a.publish(40_000, 7);
  b.publish(Infinity, 0);
  c.publish(25_000.5, 11);
  [a, b, c].forEach((sync) => {
    strictEqual(sync.earliest(), 25_000.5);
    strictEqual(sync.pending(), 18);
  });
  b.publish(10, 1);
  strictEqual(a.earliest(), 10, "a thread's later figures replace its earlier ones");
  strictEqual(c.pending(), 19);
});

Deno.test("the completion time and the reason to stop reach every thread", () => {
  const share = createWindowShare(2);
  const [a, b] = [0, 1].map((index) => new WindowSync(share, index));
  deepStrictEqual([b.completedAt(), b.stopped()], [undefined, 0]);
  a.complete(123_456.5);
  a.stop(2);
  deepStrictEqual([b.completedAt(), b.stopped()], [123_456.5, 2]);
});

Deno.test("a thread on its own never waits at a meeting", () => {
  const sync = new WindowSync(createWindowShare(1), 0);
  Array.from({ length: 1_000 }, () => sync.meet());
  sync.publish(5, 1);
  deepStrictEqual([sync.earliest(), sync.pending()], [5, 1]);
});
