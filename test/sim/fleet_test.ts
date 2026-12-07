import { deepStrictEqual, strictEqual } from "node:assert/strict";
import {
  createFleet,
  DAY,
  DEFAULT_FLEET,
  fleetBytes,
  HOUR,
  meanOnline,
  runChurn,
} from "../../src/sim/fleet.ts";
import type { FleetConfig } from "../../src/sim/types/fleet.ts";

/** A small fleet for tests: 2,000 nodes, with the default model otherwise. */
const SMALL: FleetConfig = { ...DEFAULT_FLEET, nodeCount: 2_000 };

Deno.test("capacities sum to the fleet total and spread down below 100 MB", () => {
  const config: FleetConfig = { ...DEFAULT_FLEET, nodeCount: 20_000 };
  const fleet = createFleet(config);
  const total = fleet.capacity.reduce((a, b) => a + b, 0);
  strictEqual(Math.abs(total - config.fleetStorage) / config.fleetStorage < 1e-9, true);
  strictEqual(fleet.capacity.some((c) => c < 100e6), true, "some node cannot hold 100 MB");
});

Deno.test("the mean online period gives the configured offline share", () => {
  strictEqual(meanOnline({ ...DEFAULT_FLEET, offlineDuration: 4 * HOUR }), 36 * HOUR);
});

Deno.test("each node's state takes 29 bytes before the event queue", () => {
  strictEqual(fleetBytes(createFleet(SMALL)) / SMALL.nodeCount, 29);
});

Deno.test("churn keeps the offline share near the target (seed 1, 2,000 nodes, 60 days, ±0.01)", () => {
  for (const offlineDistribution of ["lognormal", "exponential"] as const) {
    const config: FleetConfig = { ...SMALL, offlineDistribution };
    const stats = runChurn(createFleet(config), config, 60 * DAY, 2 * DAY);
    strictEqual(
      Math.abs(stats.offlineShare - config.offlineFraction) < 0.01,
      true,
      `${offlineDistribution}: ${stats.offlineShare}`,
    );
  }
});

Deno.test("the same seed gives the same run", () => {
  const run = (): unknown => {
    const fleet = createFleet(SMALL);
    return [runChurn(fleet, SMALL, 10 * DAY), [...fleet.online], [...fleet.generation]];
  };
  deepStrictEqual(run(), run());
});

Deno.test("returns come back empty at the configured share, and only then", () => {
  const none = runChurn(createFleet(SMALL), { ...SMALL, returnEmptyShare: 0 }, 10 * DAY);
  strictEqual(none.returnsEmpty, 0);
  const all: FleetConfig = { ...SMALL, returnEmptyShare: 1 };
  const fleet = createFleet(all);
  const every = runChurn(fleet, all, 10 * DAY);
  strictEqual(every.returnsEmpty, every.returns);
  strictEqual(fleet.generation.reduce((a, b) => a + b, 0), every.returns);
});

Deno.test("every node's next transition lies after the run's end", () => {
  const fleet = createFleet(SMALL);
  runChurn(fleet, SMALL, 10 * DAY);
  strictEqual(fleet.nextTransition.every((t) => t > 10 * DAY), true);
});

Deno.test("snapshots see the fleet as it stands at their times, and leave the run unchanged", () => {
  const times: number[] = [];
  const states: Uint8Array[] = [];
  const fleet = createFleet(SMALL);
  const seen = runChurn(fleet, SMALL, 10 * DAY, 0, {
    first: 2 * DAY,
    every: 3 * DAY,
    take: (time, offline) => {
      times.push(time);
      states.push(fleet.online.slice());
      strictEqual(fleet.online.filter((o) => o === 0).length, offline);
    },
  });
  deepStrictEqual(times, [2 * DAY, 5 * DAY, 8 * DAY]);
  // The fleet at a snapshot equals the fleet of a run that ends at that time.
  times.forEach((time, i) => {
    const stopped = createFleet(SMALL);
    runChurn(stopped, SMALL, time);
    deepStrictEqual(states[i], stopped.online, `snapshot at day ${time / DAY}`);
  });
  deepStrictEqual(seen, runChurn(createFleet(SMALL), SMALL, 10 * DAY));
});

Deno.test("the fleet starts in its long-run state: day one's offline share is on target (seed 1, 20,000 nodes, ±0.005)", () => {
  // A start with fresh offline periods sat near 0.085 over day one with lognormal downtime.
  for (const offlineDistribution of ["lognormal", "exponential"] as const) {
    const config: FleetConfig = { ...DEFAULT_FLEET, nodeCount: 20_000, offlineDistribution };
    const shares: number[] = [];
    runChurn(createFleet(config), config, DAY, 0, {
      first: 2 * HOUR,
      every: 2 * HOUR,
      take: (_time, offline) => shares.push(offline / config.nodeCount),
    });
    const mean = shares.reduce((a, b) => a + b, 0) / shares.length;
    strictEqual(Math.abs(mean - 0.1) < 0.005, true, `${offlineDistribution}: ${mean}`);
  }
});
