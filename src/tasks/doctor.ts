/** `deno task doctor`: check every requirement in docs/requirements.md (src/setup/doctor.ts). */
import { doctorPassed, runDoctor, thisMachine } from "../setup/doctor.ts";
import type { Status } from "../setup/types/doctor.ts";
import { runTask } from "../shared/task.ts";

const MARK: Record<Status, string> = { ok: "ok  ", warn: "warn", fail: "FAIL" };

await runTask(() => {
  const checks = runDoctor(thisMachine);
  const width = Math.max(...checks.map((c) => c.name.length));
  checks.forEach((c) => console.log(`  ${MARK[c.status]}  ${c.name.padEnd(width)}  ${c.detail}`));
  if (doctorPassed(checks)) {
    console.log("\ndoctor: every requirement is met. See docs/requirements.md.");
    return Promise.resolve(0);
  }
  console.error("\ndoctor: a requirement is not met. See docs/requirements.md.");
  return Promise.resolve(1);
});
