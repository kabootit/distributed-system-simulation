/** Types for src/setup/doctor.ts. */

export type Status = "ok" | "warn" | "fail";

/** One requirement's result. */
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
