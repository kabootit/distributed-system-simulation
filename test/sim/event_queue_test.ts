import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { EventQueue } from "../../src/sim/event_queue.ts";
import { createStream } from "../../src/sim/random.ts";
import type { QueuedEvent } from "../../src/sim/types/event_queue.ts";

/** Pop every event, as [time, kind, node]. */
const drain = (queue: EventQueue): number[][] => {
  const out: QueuedEvent = { time: 0, kind: 0, node: 0 };
  const events: number[][] = [];
  while (queue.popInto(out)) events.push([out.time, out.kind, out.node]);
  return events;
};

Deno.test("events come out in time order", () => {
  const queue = new EventQueue(4);
  [5, 1, 4, 2, 3].forEach((t, i) => queue.push(t, 0, i));
  deepStrictEqual(drain(queue).map(([t]) => t), [1, 2, 3, 4, 5]);
});

Deno.test("equal times come out in the order they went in", () => {
  const queue = new EventQueue(2);
  [7, 3, 7, 3, 7].forEach((t, i) => queue.push(t, i % 2, i));
  deepStrictEqual(drain(queue).map(([, , node]) => node), [1, 3, 0, 2, 4]);
});

Deno.test("an empty queue pops nothing", () => {
  const queue = new EventQueue();
  strictEqual(queue.popInto({ time: 0, kind: 0, node: 0 }), false);
  strictEqual(queue.size, 0);
});

Deno.test("the queue grows past its capacity and keeps every field (seed 1, 10,000 events)", () => {
  const s = createStream(1, "churn");
  const queue = new EventQueue(8);
  const pushed = Array.from({ length: 10_000 }, (_, i) => [Math.floor(s.next() * 1e6), i % 2, i]);
  pushed.forEach(([t, k, n]) => queue.push(t, k, n));
  strictEqual(queue.size, 10_000);
  const sorted = [...pushed].sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  deepStrictEqual(drain(queue), sorted);
});

Deno.test("events in lanes leave in the same order as if every event sat in the heap (seed 1, 20,000 events)", () => {
  const s = createStream(1, "churn");
  const withLanes = new EventQueue(8, 2);
  const heapOnly = new EventQueue(8);
  const lanes: number[][] = [];
  const heap: number[][] = [];
  // Timers of two fixed lengths go to the lanes, with ties among them; the rest to the heap.
  // Pops come between the pushes, so the lanes' rings wrap and grow.
  Array.from({ length: 20_000 }, (_, i) => i).forEach((i) => {
    const now = 10 * Math.floor(i / 3);
    const pick = Math.floor(s.next() * 4);
    const time = pick === 0 ? now + 600 : pick === 1 ? now + 300 : now + Math.floor(s.next() * 900);
    if (pick < 2) withLanes.pushInOrder(pick, time, pick, i);
    else withLanes.push(time, pick, i);
    heapOnly.push(time, pick, i);
    if (i % 5 === 4) {
      const a: QueuedEvent = { time: 0, kind: 0, node: 0 };
      const b: QueuedEvent = { time: 0, kind: 0, node: 0 };
      withLanes.popInto(a);
      heapOnly.popInto(b);
      lanes.push([a.time, a.kind, a.node]);
      heap.push([b.time, b.kind, b.node]);
    }
  });
  strictEqual(withLanes.size, heapOnly.size);
  strictEqual(withLanes.size, 16_000);
  deepStrictEqual([...lanes, ...drain(withLanes)], [...heap, ...drain(heapOnly)]);
});

Deno.test("a lane refuses a time earlier than its last", () => {
  const queue = new EventQueue(4, 1);
  queue.pushInOrder(0, 50, 0, 1);
  queue.pushInOrder(0, 50, 0, 2);
  throws(() => queue.pushInOrder(0, 49, 0, 3), /lane 0 takes times in order/);
  deepStrictEqual(drain(queue).map(([, , node]) => node), [1, 2]);
});

Deno.test("pops interleaved with pushes stay in order", () => {
  const queue = new EventQueue(2);
  const out: QueuedEvent = { time: 0, kind: 0, node: 0 };
  queue.push(10, 0, 0);
  queue.push(5, 0, 1);
  queue.popInto(out);
  strictEqual(out.time, 5);
  queue.push(7, 0, 2);
  queue.push(12, 0, 3);
  deepStrictEqual(drain(queue).map(([t]) => t), [7, 10, 12]);
});
