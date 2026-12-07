/**
 * `deno task cost`: print the cost model ADR-0004 carries verbatim (src/analysis/cost.ts): its
 * inputs, then each task C measurement's full-fidelity cost at full scale and what `auto` picks.
 */
import { costTable, inputsTable } from "../analysis/cost.ts";
import { runTask } from "../shared/task.ts";

await runTask(() => {
  console.log("Cost model inputs, each an estimate where it is not measured:\n");
  console.log(inputsTable());
  console.log("\nFull-fidelity cost at full scale, unvalidated until each measurement runs:\n");
  console.log(costTable());
  return Promise.resolve(0);
});
