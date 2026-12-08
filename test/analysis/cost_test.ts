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

Deno.test("the crawl costs its assets at the measured rates and memory, by URL text or by ids", () => {
  const [crawl] = costRows();
  const i = COST_INPUTS;
  strictEqual(seconds(crawl.full), i.assets / i.crawlAssetsPerSecond);
  strictEqual(seconds(crawl.proxy!), i.assets / i.crawlAssetsPerSecondByIds);
  strictEqual(crawl.full.bytes, i.assets * i.crawlBytesPerAsset);
  strictEqual(crawl.proxy!.bytes, i.assets * i.crawlBytesPerAssetByIds);
  strictEqual(seconds(crawl.proxy!) < seconds(crawl.full), true);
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

Deno.test("auto picks full fidelity while it fits, then proxies, and says when the run is over budget", () => {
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
    row(work(5)),
    row(work(1, 2_000)),
  ], budget);
  strictEqual(
    choices.map((c) => c.choice).join(),
    "full fidelity,proxy,proxy,full fidelity,full fidelity",
  );
  // 60 s, then 90 s with the proxy; the third's proxy takes the run to 120 s, past the 100 s.
  strictEqual(choices.map((c) => c.overBudget).join(), "false,false,true,true,true");
  strictEqual(choices.map((c) => c.cumulativeSeconds).join(), "60,90,120,125,126");
  strictEqual(choices.at(-1)!.bytes, 2_000);
});

Deno.test("the crawl by ids fits a default run's budget, and the crawl by URL text never did", () => {
  const choices = chooseFidelity(costRows());
  strictEqual(choices[0].choice, "proxy");
  strictEqual(choices[0].seconds < COST_INPUTS.budgetSeconds, true);
  strictEqual(choices[0].bytes < COST_INPUTS.budgetBytes, true);
  strictEqual(choices.some((c) => c.overBudget), false, "the whole run stays inside the budget");
  // With the spike's crawl by text in place of the crawl by ids, every measurement is over.
  const byText: CostInputs = {
    ...COST_INPUTS,
    crawlAssetsPerSecondByIds: 46_600,
    crawlBytesPerAssetByIds: COST_INPUTS.crawlBytesPerAsset,
  };
  strictEqual(chooseFidelity(costRows(byText), byText).every((c) => c.overBudget), true);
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
