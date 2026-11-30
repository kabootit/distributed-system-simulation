import { deepStrictEqual, strictEqual } from "node:assert/strict";
import {
  checkDeno,
  checkPlatform,
  doctorPassed,
  type Machine,
  runDoctor,
  type Status,
} from "../../src/setup/doctor.ts";

const M1: Machine = { os: "darwin", arch: "aarch64", denoVersion: "2.9.8" };

Deno.test("Deno: the minimum passes, older fails", () => {
  strictEqual(checkDeno(M1).status, "ok");
  strictEqual(checkDeno({ ...M1, denoVersion: "2.8.1" }).status, "fail");
});

Deno.test("platform: macOS on Apple Silicon passes, anything else warns", () => {
  strictEqual(checkPlatform(M1).status, "ok");
  strictEqual(checkPlatform({ ...M1, arch: "x86_64" }).status, "warn");
  strictEqual(checkPlatform({ ...M1, os: "linux" }).status, "warn");
});

Deno.test("doctor runs the checks in the order docs/requirements.md lists them", () => {
  deepStrictEqual(runDoctor(M1).map((c) => c.name), ["Deno", "macOS on Apple Silicon"]);
});

Deno.test("doctor fails only on a failed check", () => {
  const c = (status: Status): { name: string; status: Status; detail: string } => ({
    name: "x",
    status,
    detail: "",
  });
  strictEqual(doctorPassed([c("ok"), c("warn")]), true);
  strictEqual(doctorPassed([c("ok"), c("fail")]), false);
  strictEqual(doctorPassed(runDoctor({ ...M1, os: "linux", arch: "x86_64" })), true);
});
