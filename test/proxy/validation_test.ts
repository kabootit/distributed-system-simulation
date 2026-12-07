import { strictEqual } from "node:assert/strict";
import { exactUnreadable } from "../../src/proxy/availability.ts";
import {
  availabilityRows,
  availabilityTable,
  lossRow,
  lossSetting,
  lossTable,
  RAISED_RATES,
} from "../../src/proxy/validation.ts";
import { DEFAULT_FLEET } from "../../src/sim/fleet.ts";
import type { AvailabilitySnapshot } from "../../src/proxy/types/validation.ts";

const NODES = 1_000;
const OFFLINE = 100;
const CHUNKS = 1_000_000;

/** A snapshot whose scan and sample hit the exact expectation, except as `shift` moves the scan. */
function snapshot(shift: (k: number) => number = () => 0): AvailabilitySnapshot {
  const expected = (chunks: number, k: number): number =>
    Math.round(chunks * exactUnreadable(OFFLINE, NODES, k));
  const counts = (chunks: number, moved: boolean): Float64Array =>
    Float64Array.from({ length: 4 }, (_, k) => expected(chunks, k) + (moved ? shift(k) : 0));
  return {
    offline: OFFLINE,
    nodes: NODES,
    scan: { chunks: CHUNKS, atLeast: counts(CHUNKS, true) },
    sample: { chunks: 100_000, atLeast: counts(100_000, false) },
  };
}

Deno.test("counts at their expectation pass; a count 6 SE off fails", () => {
  strictEqual(availabilityRows([snapshot()], 0.1, 3).every((r) => r.pass === true), true);
  // k = 1: p ≈ 0.1, so one standard error of 10^6 chunks is 300 chunks.
  const off = availabilityRows([snapshot((k) => (k === 1 ? 1_800 : 0))], 0.1, 3);
  strictEqual(off[0].pass, false);
  strictEqual(off[0].scanGap! > 5.9, true);
  strictEqual(off[1].pass, true);
});

Deno.test("a count expected below 10 is left to exact analysis, not passed or failed", () => {
  // k = 3: p ≈ 7.3 × 10^-4, so 100,000 sampled chunks expect 73 and 10^6 scanned expect 727.
  const rows = availabilityRows(
    [{ ...snapshot(), scan: { chunks: 5_000, atLeast: new Float64Array(4) } }],
    0.1,
    3,
  );
  strictEqual(rows[2].scanGap, undefined);
  strictEqual(rows[2].sampleGap !== undefined, true);
});

Deno.test("the closed form uses the target offline fraction, not the snapshot's", () => {
  strictEqual(availabilityRows([snapshot()], 0.2, 1)[0].closedForm, CHUNKS * 0.2);
});

Deno.test("a loss row compares direct simulation with importance sampling", () => {
  const row = lossRow(lossSetting(RAISED_RATES, 2, 500, 20_000), DEFAULT_FLEET);
  strictEqual(row.direct!.losses >= 10, true);
  strictEqual(row.pass, true, `gap ${row.gap}`);
  const targetOnly = lossRow(lossSetting(RAISED_RATES, 2, 0, 1_000), DEFAULT_FLEET);
  strictEqual(targetOnly.pass, undefined);
});

Deno.test("the tables have a row per k and per setting", () => {
  strictEqual(availabilityTable(availabilityRows([snapshot()], 0.1, 3)).split("\n").length, 5);
  const row = lossRow(lossSetting(RAISED_RATES, 2, 0, 1_000), DEFAULT_FLEET);
  strictEqual(lossTable([row, row]).split("\n").length, 4);
});
