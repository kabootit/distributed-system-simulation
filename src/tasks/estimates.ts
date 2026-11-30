/** `deno task estimates`: print the closed-form estimates docs/design.md cites (src/analysis/estimates.ts). */
import { estimatesTable, INPUTS } from "../analysis/estimates.ts";
import { runTask } from "../shared/task.ts";

await runTask(() => {
  console.log(
    `Closed-form estimates, unvalidated: f = ${INPUTS.offlineFraction} offline, independent ` +
      `failures, N = 10^9 (docs/design.md, "Estimates")\n`,
  );
  console.log(estimatesTable());
  return Promise.resolve(0);
});
