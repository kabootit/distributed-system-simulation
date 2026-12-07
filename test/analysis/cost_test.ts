import { strictEqual } from "node:assert/strict";
import {
  chooseFidelity,
  COST_INPUTS,
  costRows,
  costTable,
  duration,
  INPUT_NOTES,
  inputsTable,
  magnitude,
  seconds,
} from "../../src/analysis/cost.ts";
import type { CostInputs, CostRow, Work } from "../../src/analysis/types/cost.ts";
import { readRepoFile } from "../../src/shared/repo_files.ts";

/** Equal within a relative tolerance. */
const near = (actual: number, expected: number): boolean =>
  Math.abs(actual - expected) <= 1e-9 * Math.abs(expected);

const work = (units: number, bytes = 0): Work => ({ unit: "events", units, perSecond: 1, bytes });

Deno.test("work takes its units over its rate", () => {
  strictEqual(seconds({ unit: "events", units: 600, perSecond: 4, bytes: 0 }), 150);
});

Deno.test("the crawl sends one message per link at full fidelity and one per page batched", () => {
  const [crawl] = costRows();
  const i = COST_INPUTS;
  strictEqual(crawl.full.units, i.assets * 2 + i.pages * i.linksPerPage);
  strictEqual(crawl.proxy!.units, i.assets * 2 + i.pages);
});

Deno.test("durability counts churn transitions and two events per repaired copy", () => {
  // 100,000 nodes, 1.2 transitions and 0.0006 empty returns a node-day, 30 days, 30,000 copies a node.
  const durability = costRows()[1];
  strictEqual(
    near(durability.full.units, 100_000 * 1.2 * 30 + 100_000 * 0.0006 * 30 * 30_000 * 2),
    true,
  );
});

Deno.test("read availability scans every chunk at each daily snapshot", () => {
  strictEqual(costRows()[3].full.units, 30 * 1e9);
});

Deno.test("auto picks full fidelity, then a proxy, then over budget, as the budget runs out", () => {
  const budget: CostInputs = { ...COST_INPUTS, budgetSeconds: 100, budgetBytes: 1_000 };
  const row = (full: Work, proxy?: Work): CostRow => ({
    measurement: "m",
    full,
    proxy: proxy && { ...proxy, technique: "t" },
    validation: "v",
  });
  const choices = chooseFidelity([
    row(work(60)),
    row(work(60), work(30)),
    row(work(60), work(30)),
    row(work(5, 2_000)),
  ], budget);
  strictEqual(choices.map((c) => c.choice).join(), "full fidelity,proxy,over budget,over budget");
  strictEqual(choices.at(-1)!.cumulativeSeconds, 90);
});

Deno.test("numbers and durations print in readable units", () => {
  strictEqual(magnitude(44), "44");
  strictEqual(magnitude(1.72e10), "1.72 × 10^10");
  strictEqual(duration(23.7), "23.7 s");
  strictEqual(duration(536), "8.93 min");
  strictEqual(duration(6.8e6), "78.7 days");
});

Deno.test("every input has a note, and the inputs table has a row for each", () => {
  strictEqual(Object.keys(INPUT_NOTES).length, Object.keys(COST_INPUTS).length);
  strictEqual(inputsTable().split("\n").length, Object.keys(COST_INPUTS).length + 2);
});

Deno.test("ADR-0004 carries the cost task's tables verbatim", async () => {
  const adr = await readRepoFile("docs/adr/0004-full-scale-by-proxy.md");
  strictEqual(
    adr.includes(inputsTable()),
    true,
    "paste `deno task cost`'s inputs table into ADR-0004",
  );
  strictEqual(adr.includes(costTable()), true, "paste `deno task cost`'s cost table into ADR-0004");
});
