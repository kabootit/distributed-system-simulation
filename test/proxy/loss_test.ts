import { deepStrictEqual, strictEqual } from "node:assert/strict";
import {
  approximateLossRate,
  directLossRate,
  emptyReturnRate,
  importanceLossRate,
} from "../../src/proxy/loss.ts";
import { DEFAULT_FLEET, HOUR } from "../../src/sim/fleet.ts";
import type { LossModel, LossRate } from "../../src/proxy/types/loss.ts";

const YEAR = 365 * 24 * HOUR;

/** Raised rates where direct simulation sees losses within a fraction of a second. */
const RAISED: LossModel = {
  fleet: { ...DEFAULT_FLEET, returnEmptyShare: 0.05 },
  replicas: 2,
  repairDelay: 12 * HOUR,
};

/** Gap between two rates in combined standard errors. */
const gap = (a: LossRate, b: LossRate): number =>
  Math.abs(a.rate - b.rate) / Math.hypot(a.standardError, b.standardError);

Deno.test("an empty return comes once in 1 / share cycles of 40 hours", () => {
  strictEqual(emptyReturnRate({ ...RAISED, fleet: DEFAULT_FLEET }), 0.001 / (40 * HOUR));
});

Deno.test("importance sampling agrees with direct simulation at raised rates (seed 1, k = 2, 5 SE)", () => {
  const direct = directLossRate(RAISED, 1_000, 10 * YEAR, 1);
  const importance = importanceLossRate(RAISED, 50_000, 0.5, 2);
  strictEqual(direct.losses > 100, true, `direct losses: ${direct.losses}`);
  strictEqual(gap(direct, importance) <= 5, true, `gap ${gap(direct, importance)}`);
});

Deno.test("biased and unbiased episodes estimate the same rate (seed 1, k = 2, 5 SE)", () => {
  const unbiased = importanceLossRate(RAISED, 100_000, RAISED.fleet.returnEmptyShare, 3);
  const biased = importanceLossRate(RAISED, 100_000, 0.5, 4);
  strictEqual(gap(unbiased, biased) <= 5, true, `gap ${gap(unbiased, biased)}`);
});

Deno.test("the closed form sits within 10% of importance sampling at raised and target rates", () => {
  const target: LossModel = { fleet: DEFAULT_FLEET, replicas: 2, repairDelay: HOUR };
  for (const model of [RAISED, target]) {
    const importance = importanceLossRate(model, 200_000, 0.5, 5);
    const ratio = approximateLossRate(model).rate / importance.rate;
    strictEqual(Math.abs(ratio - 1) < 0.1, true, `ratio ${ratio}`);
  }
});

Deno.test("the same seed gives the same estimates", () => {
  deepStrictEqual(directLossRate(RAISED, 50, YEAR, 9), directLossRate(RAISED, 50, YEAR, 9));
  deepStrictEqual(
    importanceLossRate(RAISED, 1_000, 0.5, 9),
    importanceLossRate(RAISED, 1_000, 0.5, 9),
  );
});
