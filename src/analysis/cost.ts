/**
 * The cost model behind ADR-0004: each task C measurement's full-fidelity work at full scale, in
 * time and memory at the rates measured on this machine, and what `auto` fidelity picks. Every
 * number it prints is an estimate, unvalidated until the build step that runs the measurement
 * records its own cost.
 */
import { DEFAULT_CORPUS } from "../corpus/config.ts";
import { approximateLossRate } from "../proxy/loss.ts";
import { MIN_EXPECTED, TARGET_RATES, YEAR } from "../proxy/validation.ts";
import { DAY, DEFAULT_FLEET, meanOnline } from "../sim/fleet.ts";
import { formatValue } from "./estimates.ts";
import type { Choice, CostChoice, CostInputs, CostRow, InputNote, Work } from "./types/cost.ts";

const CYCLE_DAYS = (meanOnline(DEFAULT_FLEET) + DEFAULT_FLEET.offlineDuration) / DAY;

export const COST_INPUTS: CostInputs = {
  eventsPerSecond: 4_530_000,
  chunkChecksPerSecond: 53_500_000,
  episodesPerSecond: 5_420_000,
  crawlAssetsPerSecond: 39_300,
  crawlAssetsPerSecondBatched: 46_600,
  crawlBytesPerAsset: 347,
  assets: DEFAULT_CORPUS.assetCount,
  nodes: DEFAULT_FLEET.nodeCount,
  emptyReturnsPerNodeDay: DEFAULT_FLEET.returnEmptyShare / CYCLE_DAYS,
  transitionsPerNodeDay: 2 / CYCLE_DAYS,
  chunksPerAsset: 1,
  replicas: 3,
  days: 30,
  snapshotsPerDay: 1,
  sampledChunks: 10_000_000,
  episodes: 10_000_000,
  eventsPerRepair: 2,
  eventsPerRead: 4,
  reads: 10_000_000,
  bytesPerRepair: 16,
  budgetSeconds: 600,
  budgetBytes: 16e9,
};

/** What each input means and where its value comes from, for the inputs table. */
export const INPUT_NOTES: Record<keyof CostInputs, InputNote> = {
  eventsPerSecond: {
    description: "Simulation events a second",
    source: "measured",
    reference: "`measure:churn`, lowest lognormal run of three",
  },
  chunkChecksPerSecond: {
    description: "Chunks scanned a second",
    source: "measured",
    reference: "`measure:proxy`, lowest of three runs",
  },
  episodesPerSecond: {
    description: "Importance-sampled episodes a second",
    source: "measured",
    reference: "`measure:proxy`, lowest of three runs",
  },
  crawlAssetsPerSecond: {
    description: "Assets crawled a second, one event per link",
    source: "measured",
    reference: "`measure:crawl`, lowest of the recorded runs without churn",
  },
  crawlAssetsPerSecondBatched: {
    description: "Assets crawled a second, batched events",
    source: "measured",
    reference: "`measure:crawl`, lowest of the recorded runs without churn",
  },
  crawlBytesPerAsset: {
    description:
      "Crawl memory per asset, an upper bound: bytes held at a crawl's end over its assets",
    source: "measured",
    reference: "`measure:crawl`, highest of the recorded runs",
  },
  assets: { description: "Assets in the corpus", source: "configured", reference: "`assetCount`" },
  nodes: { description: "Nodes", source: "configured", reference: "`nodeCount`" },
  emptyReturnsPerNodeDay: {
    description: "Empty returns per node a day",
    source: "configured",
    reference: "ADR-0002 churn",
  },
  transitionsPerNodeDay: {
    description: "Online and offline transitions per node a day",
    source: "configured",
    reference: "ADR-0002 churn",
  },
  chunksPerAsset: { description: "Chunks per asset", source: "assumed", reference: "chunking ADR" },
  replicas: { description: "Copies per chunk, k", source: "assumed", reference: "replication ADR" },
  days: {
    description: "Virtual days a run serves and repairs",
    source: "assumed",
    reference: "`serveDuration`",
  },
  snapshotsPerDay: {
    description: "Availability snapshots a day",
    source: "assumed",
    reference: "this ADR",
  },
  sampledChunks: {
    description: "Chunks per sampled snapshot",
    source: "assumed",
    reference: "this ADR",
  },
  episodes: {
    description: "Importance-sampled episodes",
    source: "assumed",
    reference: "this ADR",
  },
  eventsPerRepair: {
    description: "Events per repaired copy: read and write",
    source: "assumed",
    reference: "repair ADR",
  },
  eventsPerRead: {
    description: "Events per client read",
    source: "assumed",
    reference: "ingress ADR",
  },
  reads: { description: "Client reads a run", source: "assumed", reference: "this ADR" },
  bytesPerRepair: {
    description: "Bytes per recorded repaired copy",
    source: "assumed",
    reference: "repair ADR",
  },
  budgetSeconds: {
    description: "Time budget of a default run, in seconds",
    source: "assumed",
    reference: "this ADR",
  },
  budgetBytes: {
    description: "Memory budget of a default run, in bytes",
    source: "assumed",
    reference: "this ADR",
  },
};

/** Seconds a piece of work takes. */
export function seconds(work: Work): number {
  return work.units / work.perSecond;
}

/** The task C measurements in their order, each with its full-fidelity work and its proxy. */
export function costRows(i: CostInputs = COST_INPUTS): CostRow[] {
  const chunks = i.assets * i.chunksPerAsset;
  const crawlBytes = i.assets * i.crawlBytesPerAsset;
  const repairs = i.nodes * i.emptyReturnsPerNodeDay * i.days * (chunks * i.replicas / i.nodes);
  const lossPerChunkYear = approximateLossRate({
    fleet: { ...DEFAULT_FLEET, returnEmptyShare: TARGET_RATES.returnEmptyShare },
    replicas: i.replicas,
    repairDelay: TARGET_RATES.repairDelay,
  }).rate * YEAR;
  const eventsPerChunkYear = i.replicas * i.transitionsPerNodeDay * 365;
  const snapshots = i.days * i.snapshotsPerDay;
  return [
    {
      measurement: "Crawl completeness and dedup correctness",
      full: {
        unit: "assets",
        units: i.assets,
        perSecond: i.crawlAssetsPerSecond,
        bytes: crawlBytes,
      },
      proxy: {
        technique: "batched events: one for a batch's fetches, one for its links",
        unit: "assets",
        units: i.assets,
        perSecond: i.crawlAssetsPerSecondBatched,
        bytes: crawlBytes,
      },
      validation:
        "batched against one event per link at 10^6 assets: identical counts without churn, 0.907% against 0.910% duplicates under harsh churn (passed, ADR-0005)",
    },
    {
      measurement: "Durability (replica counts) and recovery time",
      full: {
        unit: "events",
        units: i.nodes * i.transitionsPerNodeDay * i.days + repairs * i.eventsPerRepair,
        perSecond: i.eventsPerSecond,
        bytes: repairs * i.bytesPerRepair,
      },
      proxy: undefined,
      validation: "none needed: full fidelity, closed form beside",
    },
    {
      measurement: `Permanent loss (${MIN_EXPECTED} observed)`,
      full: {
        unit: "events",
        units: MIN_EXPECTED / lossPerChunkYear * eventsPerChunkYear,
        perSecond: i.eventsPerSecond,
        bytes: 0,
      },
      proxy: {
        technique: "exact analysis plus importance sampling",
        unit: "episodes",
        units: i.episodes,
        perSecond: i.episodesPerSecond,
        bytes: 0,
      },
      validation: "against direct simulation at raised rates, within 5 SE (passed, this ADR)",
    },
    {
      measurement: "Read availability",
      full: {
        unit: "chunk checks",
        units: snapshots * chunks,
        perSecond: i.chunkChecksPerSecond,
        bytes: i.nodes,
      },
      proxy: {
        technique: "sampled chunks at each snapshot",
        unit: "chunk checks",
        units: snapshots * i.sampledChunks,
        perSecond: i.chunkChecksPerSecond,
        bytes: i.nodes,
      },
      validation: "scan, sample and exact analysis at 10^9 chunks, within 5 SE (passed, this ADR)",
    },
    {
      measurement: "Read tail latency",
      full: {
        unit: "events",
        units: i.reads * i.eventsPerRead,
        perSecond: i.eventsPerSecond,
        bytes: 0,
      },
      proxy: undefined,
      validation:
        "histogram quantiles against sorted latencies, within one bucket (serve path deliverable)",
    },
  ];
}

/**
 * What `auto` fidelity picks, in task C order: full fidelity when it fits the time and memory left
 * in the budget, otherwise the proxy when the measurement has one. The run does the work either
 * way, so a measurement that fits neither way puts the run over budget from there on.
 */
export function chooseFidelity(rows: CostRow[], i: CostInputs = COST_INPUTS): CostChoice[] {
  const fits = (spent: CostChoice | undefined, work: Work): boolean =>
    (spent?.cumulativeSeconds ?? 0) + seconds(work) <= i.budgetSeconds &&
    (spent?.bytes ?? 0) + work.bytes <= i.budgetBytes;
  return rows.reduce((done: CostChoice[], row): CostChoice[] => {
    const spent = done.at(-1);
    const choice: Choice = fits(spent, row.full) || row.proxy === undefined
      ? "full fidelity"
      : "proxy";
    const work = choice === "proxy" ? row.proxy! : row.full;
    return [...done, {
      row,
      choice,
      seconds: seconds(work),
      bytes: (spent?.bytes ?? 0) + work.bytes,
      cumulativeSeconds: (spent?.cumulativeSeconds ?? 0) + seconds(work),
      overBudget: !fits(spent, work),
    }];
  }, []);
}

const SIGNIFICANT = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 });

/** A count, with a power of ten from a million up. */
export function magnitude(n: number): string {
  if (n < 1e6) return SIGNIFICANT.format(n);
  const power = Math.floor(Math.log10(n));
  return `${SIGNIFICANT.format(n / 10 ** power)} × 10^${power}`;
}

/** A duration in seconds, in the largest unit that keeps it readable. */
export function duration(s: number): string {
  const units: [number, string][] = [[365 * 86_400, "years"], [86_400, "days"], [3_600, "h"], [
    60,
    "min",
  ]];
  const [size, name] = units.find(([size]) => s >= 2 * size) ?? [1, "s"];
  return `${magnitude(s / size)} ${name}`;
}

/** The inputs as a markdown table. */
export function inputsTable(i: CostInputs = COST_INPUTS): string {
  return [
    "| Input | Value | Source |",
    "| --- | --- | --- |",
    ...(Object.keys(INPUT_NOTES) as (keyof CostInputs)[]).map((key) => {
      const note = INPUT_NOTES[key];
      return `| ${note.description} | ${magnitude(i[key])} | ${note.source}: ${note.reference} |`;
    }),
  ].join("\n");
}

/** The measurements as a markdown table: full fidelity's cost, `auto`'s choice, its validation. */
export function costTable(i: CostInputs = COST_INPUTS): string {
  return [
    "| Measurement | Full fidelity at full scale | Time | Memory | `auto` picks | Its time | Run so far | Validation |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...chooseFidelity(costRows(i), i).map((c) => {
      const picked = c.choice === "proxy" ? c.row.proxy!.technique : c.choice;
      return `| ${c.row.measurement} | ${magnitude(c.row.full.units)} ${c.row.full.unit} | ${
        duration(seconds(c.row.full))
      } | ${formatValue(c.row.full.bytes, "bytes")} | ${picked} | ${duration(c.seconds)} | ${
        duration(c.cumulativeSeconds)
      }, ${formatValue(c.bytes, "bytes")}${
        c.overBudget ? ": **over budget**" : ""
      } | ${c.row.validation} |`;
    }),
  ].join("\n");
}
