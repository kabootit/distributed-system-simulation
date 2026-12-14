import { rejects, strictEqual } from "node:assert/strict";
import { withDeadline } from "../../src/shared/deadline.ts";

/** Work that never settles, as threads stuck waiting on each other never answer. */
const never = (): Promise<number> => new Promise(() => {});

Deno.test("work that never finishes is stopped at its deadline, with the reason", async () => {
  const started = performance.now();
  await rejects(withDeadline(never(), 0.05, "stuck past the limit"), /stuck past the limit/);
  const waited = performance.now() - started;
  strictEqual(waited >= 45 && waited < 2_000, true, `waited ${waited} ms`);
});

Deno.test("work that finishes in time gives its result, and leaves no timer behind", async () => {
  strictEqual(await withDeadline(Promise.resolve(7), 60, "late"), 7);
  const soon = new Promise<string>((resolve) => setTimeout(() => resolve("done"), 10));
  strictEqual(await withDeadline(soon, 60, "late"), "done");
});

Deno.test("work that fails in time fails with its own error", async () => {
  await rejects(withDeadline(Promise.reject(new Error("its own")), 60, "late"), /its own/);
});

Deno.test("a deadline that is not finite, or too long for a timer, sets none", async () => {
  const work = Promise.resolve(1);
  strictEqual(withDeadline(work, Infinity, "late"), work, "the work itself comes back");
  strictEqual(withDeadline(work, 1e9, "late"), work);
  strictEqual(
    await withDeadline(Promise.resolve(2), 0, "late"),
    2,
    "a deadline of 0 still lets settled work through",
  );
});
