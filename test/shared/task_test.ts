import { deepStrictEqual } from "node:assert/strict";
import { runTask } from "../../src/shared/task.ts";
import { MIN_DENO } from "../../src/shared/deno_version.ts";

Deno.test("a task exits with the code its main returns", async () => {
  const codes: number[] = [];
  await runTask(() => Promise.resolve(3), (code) => void codes.push(code), MIN_DENO);
  deepStrictEqual(codes, [3]);
});

Deno.test("on an older Deno, a task exits 1 without running main", async () => {
  const codes: number[] = [];
  const ran: string[] = [];
  const quiet = console.error;
  console.error = () => {};
  try {
    await runTask(
      () => {
        ran.push("main");
        return Promise.resolve(0);
      },
      (code) => void codes.push(code),
      "2.8.1",
    );
  } finally {
    console.error = quiet;
  }
  deepStrictEqual([codes, ran], [[1], []]);
});
