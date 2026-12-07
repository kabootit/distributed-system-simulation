/**
 * `deno task measure:proxy`: the spike behind ADR-0004. Fleet churn at the target scale, with
 * snapshots one virtual day apart after a two-day warm-up; at each, every chunk scanned for
 * unreadability at each k from 1 to 10, a uniform sample of chunks, and the exact analysis. Then
 * permanent loss by direct simulation, importance sampling and closed form (src/proxy/).
 * Options: `--chunks=` (default 1,000,000,000), `--snapshots=` (default 3), `--samples=` per
 * snapshot (default 10,000,000).
 */
import { createFleet, DAY, DEFAULT_FLEET, runChurn } from "../sim/fleet.ts";
import { MAX_REPLICAS, sampleUnreadable, scanUnreadable } from "../proxy/availability.ts";
import {
  availabilityRows,
  availabilityTable,
  LOSS_SETTINGS,
  lossRow,
  lossTable,
} from "../proxy/validation.ts";
import type { AvailabilitySnapshot } from "../proxy/types/validation.ts";
import { runTask } from "../shared/task.ts";

const WARMUP = 2 * DAY;
/** The scan rate the last recorded run measured (ADR-0004), for the time estimate printed first. */
const EXPECTED_CHUNKS_PER_SECOND = 54e6;
/** About how long the permanent-loss settings take, in seconds. */
const EXPECTED_LOSS_SECONDS = 20;

/** A numeric option's value, or its default when absent. */
function option(name: string, fallback: number): number {
  const arg = Deno.args.find((a) => a.startsWith(`--${name}=`));
  return arg === undefined ? fallback : Number(arg.slice(name.length + 3));
}

const count = (n: number): string => Math.round(n).toLocaleString("en-US");

await runTask(() => {
  const chunks = option("chunks", 1_000_000_000);
  const snapshots = option("snapshots", 3);
  const samples = option("samples", 10_000_000);
  const valid = [chunks, snapshots, samples].every((v) => Number.isSafeInteger(v) && v >= 1);
  if (!valid || chunks > 2 ** 32) {
    console.error(
      "measure:proxy: --chunks (up to 2^32), --snapshots and --samples take positive whole numbers",
    );
    return Promise.resolve(1);
  }
  const config = DEFAULT_FLEET;
  const expected = chunks * snapshots / EXPECTED_CHUNKS_PER_SECOND + EXPECTED_LOSS_SECONDS;
  console.log(`Expected: about ${Math.round(expected)} s, under 1 GB of memory.\n`);

  const fleet = createFleet(config);
  const taken: AvailabilitySnapshot[] = [];
  let scanSeconds = 0;
  runChurn(fleet, config, WARMUP + (snapshots - 1) * DAY, 0, {
    first: WARMUP,
    every: DAY,
    take: (_time, offline) => {
      const start = performance.now();
      const scan = scanUnreadable(fleet.online, config.seed, chunks);
      scanSeconds += (performance.now() - start) / 1000;
      const sample = sampleUnreadable(fleet.online, config.seed, chunks, samples, config.seed + 1);
      taken.push({ offline, nodes: config.nodeCount, scan, sample });
    },
  });
  const availability = availabilityRows(taken, config.offlineFraction, MAX_REPLICAS);
  console.log(
    `Read availability, seed ${config.seed}, ${count(config.nodeCount)} nodes, ${count(chunks)} ` +
      `chunks, ${snapshots} snapshots a day apart (offline: ${
        taken.map((s) => count(s.offline)).join(", ")
      }), ${count(samples)} sampled chunks each; scans ${scanSeconds.toFixed(1)} s, ${
        count(chunks * snapshots / scanSeconds)
      } chunks a second; ${Deno.build.os} ${Deno.build.arch}, Deno ${Deno.version.deno}\n`,
  );
  console.log(availabilityTable(availability));

  const loss = LOSS_SETTINGS.map((s) => lossRow(s, config));
  const episodes = LOSS_SETTINGS.reduce((a, s) => a + s.episodes, 0);
  const episodeSeconds = loss.reduce((a, r) => a + r.importanceSeconds, 0);
  console.log(
    `\nPermanent loss, chunks lost per billion per year, placeholder repair; importance sampling ` +
      `${count(episodes / episodeSeconds)} episodes a second\n`,
  );
  console.log(lossTable(loss));
  console.log(`\nResident memory at the end: ${(Deno.memoryUsage().rss / 1e6).toFixed(0)} MB`);

  const checks = [...availability, ...loss].map((r) => r.pass);
  return Promise.resolve(checks.every((p) => p !== false) ? 0 : 1);
});
