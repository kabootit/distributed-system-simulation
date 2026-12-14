/**
 * Closed-form estimates the design doc cites (docs/design.md, "Estimates").
 *
 * Every number here is analysis, not measurement: it assumes independent node failures at the
 * plan's offline fraction, and it stays "unvalidated" until the simulation checks it
 * (docs/rules/verify-derived-values.md). `deno task estimates` prints `estimatesTable()`, and
 * test/analysis/estimates_test.ts checks that docs/design.md carries that table verbatim.
 */
import type { Estimate, EstimateInputs, Unit } from "./types/estimates.ts";

/** The plan's target-scale values (docs/plans/2026-11-30-project-plan.md, "Target scale"). */
export const INPUTS: EstimateInputs = {
  offlineFraction: 0.1,
  itemCount: 1e9,
  nodeCount: 100_000,
  fleetStorage: 10e15,
  corpusSizeMax: 100e12,
};

/** Rejects a probability outside [0, 1]. */
function checkProbability(f: number): void {
  if (!(f >= 0 && f <= 1)) throw new RangeError(`probability ${f} is outside [0, 1]`);
}

/** The chance that all k holders of a chunk are offline at one instant: f^k. */
export function replicaUnavailable(f: number, k: number): number {
  checkProbability(f);
  return f ** k;
}

/**
 * The binomial coefficient C(n, i). Each step computes C(n, j + 1) = C(n, j) × (n - j) / (j + 1),
 * an integer at every step, so the result is exact while it stays below 2^53.
 */
export function binomial(n: number, i: number): number {
  return i < 0 || i > n
    ? 0
    : Array.from({ length: i }, (_, j) => j).reduce((c, j) => c * (n - j) / (j + 1), 1);
}

/** The chance that exactly i of n independent shards are offline. */
export function binomialPmf(n: number, i: number, f: number): number {
  checkProbability(f);
  return binomial(n, i) * f ** i * (1 - f) ** (n - i);
}

/**
 * The chance that an erasure-coded object (data + parity shards, any `data` of them enough to
 * rebuild it) is unreadable at one instant: more than `parity` of its shards offline.
 */
export function erasureUnavailable(f: number, data: number, parity: number): number {
  const n = data + parity;
  return Array.from({ length: n - parity }, (_, j) => parity + 1 + j)
    .map((i) => binomialPmf(n, i, f))
    .reduce((a, b) => a + b, 0);
}

/**
 * The chance that a consensus group of `members` nodes has no majority online at one instant: the
 * same tail as an erasure code that needs a majority of its shards.
 */
export function quorumUnavailable(f: number, members: number): number {
  const majority = Math.floor(members / 2) + 1;
  return erasureUnavailable(f, majority, members - majority);
}

/**
 * The chance that a worker goes offline while it holds a batch: the batch's duration over the
 * worker's mean online period (ADR-0005). The share of fetches a crawl repeats stays near it.
 */
export function batchLossChance(batchSeconds: number, meanOnlineSeconds: number): number {
  return Math.min(1, batchSeconds / meanOnlineSeconds);
}

/**
 * The share of time a frontier shard has no owner: the lease its owner keeps while offline plus
 * the new owner's rebuild, over the owner's mean online period (ADR-0005).
 */
export function ownerlessShare(
  leaseSeconds: number,
  rebuildSeconds: number,
  meanOnlineSeconds: number,
): number {
  return Math.min(1, (leaseSeconds + rebuildSeconds) / meanOnlineSeconds);
}

/** The expected number of items in a state, given each one's probability. */
export function expectedCount(items: number, p: number): number {
  return items * p;
}

/** 1, 2, 3, … */
function* naturals(): Generator<number> {
  for (let k = 1;; k++) yield k;
}

/** The smallest replication factor k with fewer than `target` items expected unreadable. */
export function minReplicas(f: number, items: number, target: number): number {
  checkProbability(f);
  if (f === 1) throw new RangeError("with every node offline, no replication factor suffices");
  return naturals().find((k) => expectedCount(items, replicaUnavailable(f, k)) < target)!;
}

/**
 * The birthday bound: the chance that any two of `keys` random `bits`-bit hashes collide,
 * -expm1(-n(n-1) / 2^(bits+1)), accurate for tiny values.
 */
export function collisionProbability(keys: number, bits: number): number {
  return -Math.expm1(-(keys * (keys - 1)) / 2 ** (bits + 1));
}

/** Storage used per byte of data by an erasure code: (data + parity) / data. */
export function erasureOverhead(data: number, parity: number): number {
  return (data + parity) / data;
}

/** The largest replication factor the fleet's total storage could hold, ignoring per-node spread. */
export function maxReplicasByStorage(fleetStorage: number, corpusSizeMax: number): number {
  return Math.floor(fleetStorage / corpusSizeMax);
}

const { offlineFraction: f, itemCount: n, nodeCount, fleetStorage, corpusSizeMax } = INPUTS;

/** Replication factors and erasure codes the doc compares. */
const REPLICAS = [2, 3, 5, 9, 10];
const CODES: Array<[number, number]> = [[10, 5], [10, 10], [10, 20]];

/** Every estimate the design doc cites, in the order the doc's table lists them. */
export const ESTIMATES: Estimate[] = [
  ...REPLICAS.map((k): Estimate => ({
    name: `Chunks unreadable at one instant, per billion, ${k} replicas (${k}x storage)`,
    formula: `N × f^${k}`,
    value: expectedCount(n, replicaUnavailable(f, k)),
    unit: "count",
  })),
  ...CODES.map(([data, parity]): Estimate => ({
    name: `Objects unreadable at one instant, per billion, erasure ${data}+${parity} (${
      erasureOverhead(data, parity)
    }x storage)`,
    formula: `N × P(more than ${parity} of ${data + parity} shards offline)`,
    value: expectedCount(n, erasureUnavailable(f, data, parity)),
    unit: "count",
  })),
  ...[3, 5, 7].map((members): Estimate => ({
    name: `Share of time a ${members}-node coordination group has no majority online`,
    formula: `P(more than ${members - Math.floor(members / 2) - 1} of ${members} offline)`,
    value: quorumUnavailable(f, members),
    unit: "probability",
  })),
  {
    name: "Smallest replication factor with under 1 unreadable chunk per billion",
    formula: "min k: N × f^k < 1",
    value: minReplicas(f, n, 1),
    unit: "count",
  },
  {
    name: "Storage headroom: fleet storage over corpus size",
    formula: "10 PB / 100 TB",
    value: fleetStorage / corpusSizeMax,
    unit: "ratio",
  },
  {
    name: "Largest replication factor the fleet's storage could hold",
    formula: "floor(10 PB / 100 TB)",
    value: maxReplicasByStorage(fleetStorage, corpusSizeMax),
    unit: "count",
  },
  {
    name: "Average storage per node",
    formula: "10 PB / 100,000",
    value: fleetStorage / nodeCount,
    unit: "bytes",
  },
  {
    name: "Average corpus share per node, per replica",
    formula: "100 TB / 100,000",
    value: corpusSizeMax / nodeCount,
    unit: "bytes",
  },
  ...[64, 128, 256].map((bits): Estimate => ({
    name: `Chance of any collision among a billion ${bits}-bit hashes`,
    formula: `1 - exp(-N(N-1) / 2^${bits + 1})`,
    value: collisionProbability(n, bits),
    unit: "probability",
  })),
];

const SIGNIFICANT = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 });
const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];

/** A value as the table shows it: three significant digits, exponents for tiny numbers. */
export function formatValue(value: number, unit: Unit): string {
  if (unit === "bytes") {
    const power = Math.min(Math.floor(Math.log10(Math.max(value, 1)) / 3), BYTE_UNITS.length - 1);
    return `${SIGNIFICANT.format(value / 1000 ** power)} ${BYTE_UNITS[power]}`;
  }
  if (unit === "ratio") return `${SIGNIFICANT.format(value)}x`;
  return value !== 0 && Math.abs(value) < 1e-3
    ? value.toExponential(2).replace("e-", " × 10^-")
    : SIGNIFICANT.format(value);
}

/** The estimates as the markdown table the task prints and the design doc embeds. */
export function estimatesTable(estimates: Estimate[] = ESTIMATES): string {
  return [
    "| Estimate | Formula | Value |",
    "| --- | --- | --- |",
    ...estimates.map((e) => `| ${e.name} | \`${e.formula}\` | ${formatValue(e.value, e.unit)} |`),
  ].join("\n");
}
