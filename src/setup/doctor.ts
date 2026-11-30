/**
 * Doctor: check every requirement in docs/requirements.md.
 *
 * The checks read only what Deno reports about itself and the machine, so they
 * need no permissions and take the machine as a value: tests describe an Intel
 * Mac or an old Deno without having one.
 */
import { denoVersionProblem } from "../shared/deno_version.ts";

export type Status = "ok" | "warn" | "fail";

export interface Check {
  name: string;
  status: Status;
  detail: string;
}

/** What the checks read about the machine: `Deno.build` and `Deno.version` in a real run. */
export interface Machine {
  os: string;
  arch: string;
  denoVersion: string;
}

export const thisMachine: Machine = {
  os: Deno.build.os,
  arch: Deno.build.arch,
  denoVersion: Deno.version.deno,
};

/** Every task is a Deno program, so an older Deno fails. */
export function checkDeno(machine: Machine): Check {
  const problem = denoVersionProblem(machine.denoVersion);
  return problem === null
    ? { name: "Deno", status: "ok", detail: machine.denoVersion }
    : { name: "Deno", status: "fail", detail: problem };
}

/**
 * The project runs on macOS on Apple Silicon, the one platform tested. Deno runs elsewhere too, so
 * another platform warns rather than fails.
 */
export function checkPlatform(machine: Machine): Check {
  const detail = `${machine.os} ${machine.arch}`;
  return machine.os === "darwin" && machine.arch === "aarch64"
    ? { name: "macOS on Apple Silicon", status: "ok", detail }
    : {
      name: "macOS on Apple Silicon",
      status: "warn",
      detail: `${detail}: untested; the tested platform is darwin aarch64`,
    };
}

/** Every check, in the order docs/requirements.md lists them. */
export function runDoctor(machine: Machine): Check[] {
  return [checkDeno(machine), checkPlatform(machine)];
}

/** Doctor fails only when a check fails; a warning passes. */
export function doctorPassed(checks: Check[]): boolean {
  return !checks.some((c) => c.status === "fail");
}
