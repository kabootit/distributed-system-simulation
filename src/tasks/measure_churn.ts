/**
 * `deno task measure:churn`: run fleet churn at the target scale (src/sim/fleet.ts) with each
 * downtime distribution, and print what ADR-0002 cites: events, wall time, events per second,
 * state bytes per node, the process's resident memory, and the observed offline share.
 */
import { createFleet, DAY, DEFAULT_FLEET, fleetBytes, runChurn } from "../sim/fleet.ts";
import type { DowntimeDistribution, FleetConfig } from "../sim/types/fleet.ts";
import { runTask } from "../shared/task.ts";

const DAYS = 30;
const WARMUP_DAYS = 2;
const DISTRIBUTIONS: DowntimeDistribution[] = ["lognormal", "exponential"];
/** The plan's largest file: a node below this cannot hold one whole. */
const SMALL_FILE = 100e6;

/** One distribution's run, as a table row. */
function measure(distribution: DowntimeDistribution): string {
  const config: FleetConfig = { ...DEFAULT_FLEET, offlineDistribution: distribution };
  const start = performance.now();
  const fleet = createFleet(config);
  const stats = runChurn(fleet, config, DAYS * DAY, WARMUP_DAYS * DAY);
  const seconds = (performance.now() - start) / 1000;
  const bytesPerNode = (fleetBytes(fleet) + stats.queueBytes) / config.nodeCount;
  const rssMB = Deno.memoryUsage().rss / 1e6;
  return `| ${distribution} | ${config.nodeCount.toLocaleString("en-US")} | ${DAYS} | ${
    stats.events.toLocaleString("en-US")
  } | ${seconds.toFixed(2)} s | ${Math.round(stats.events / seconds).toLocaleString("en-US")} | ${
    bytesPerNode.toFixed(0)
  } | ${rssMB.toFixed(0)} MB | ${stats.offlineShare.toFixed(4)} | ${
    stats.returnsEmpty.toLocaleString("en-US")
  } of ${stats.returns.toLocaleString("en-US")} | ${
    fleet.capacity.filter((c) => c < SMALL_FILE).length.toLocaleString("en-US")
  } |`;
}

await runTask(() => {
  console.log(
    `Fleet churn at the target scale, seed ${DEFAULT_FLEET.seed}, offline share counted after ` +
      `${WARMUP_DAYS} warm-up days; ${Deno.build.os} ${Deno.build.arch}, Deno ${Deno.version.deno}\n`,
  );
  console.log(
    "| Downtime | Nodes | Virtual days | Events | Wall time | Events per second | State bytes per node | Resident memory | Offline share | Returns empty | Nodes under 100 MB |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  DISTRIBUTIONS.forEach((d) => console.log(measure(d)));
  return Promise.resolve(0);
});
