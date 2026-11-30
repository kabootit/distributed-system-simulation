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
