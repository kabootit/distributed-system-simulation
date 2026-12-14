import { strictEqual, throws } from "node:assert/strict";
import {
  batchLossChance,
  binomial,
  binomialPmf,
  collisionProbability,
  erasureOverhead,
  erasureUnavailable,
  ESTIMATES,
  estimatesTable,
  expectedCount,
  formatValue,
  maxReplicasByStorage,
  minReplicas,
  ownerlessShare,
  quorumUnavailable,
  replicaUnavailable,
} from "../../src/analysis/estimates.ts";
import { readRepoFile } from "../../src/shared/repo_files.ts";

/** Equal within a relative tolerance. */
const near = (actual: number, expected: number, tolerance = 1e-9): void =>
  strictEqual(
    Math.abs(actual - expected) <= tolerance * Math.abs(expected),
    true,
    `${actual} is not within ${tolerance} of ${expected}`,
  );

Deno.test("replicas: all k holders offline is f^k", () => {
  near(replicaUnavailable(0.1, 3), 1e-3);
  near(replicaUnavailable(0.5, 2), 0.25);
  strictEqual(replicaUnavailable(0, 3), 0);
  throws(() => replicaUnavailable(1.5, 3), RangeError);
  throws(() => replicaUnavailable(-0.1, 3), RangeError);
});

Deno.test("binomial coefficients are exact", () => {
  strictEqual(binomial(5, 2), 10);
  strictEqual(binomial(20, 10), 184756);
  strictEqual(binomial(30, 15), 155117520);
  strictEqual(binomial(4, 0), 1);
  strictEqual(binomial(4, 5), 0);
});

Deno.test("binomial terms over every outcome sum to 1", () => {
  const n = 20;
  const total = Array.from({ length: n + 1 }, (_, i) => binomialPmf(n, i, 0.1))
    .reduce((a, b) => a + b, 0);
  near(total, 1, 1e-12);
});

Deno.test("erasure: no parity means any offline shard makes the object unreadable", () => {
  near(erasureUnavailable(0.1, 10, 0), 1 - 0.9 ** 10);
  near(erasureUnavailable(0.1, 1, 1), 0.01);
  near(erasureUnavailable(0.1, 1, 2), 1e-3);
});

Deno.test("erasure: the tail matches a direct sum, and more parity is never worse", () => {
  const direct = Array.from({ length: 10 }, (_, j) => binomialPmf(20, 11 + j, 0.1))
    .reduce((a, b) => a + b, 0);
  near(erasureUnavailable(0.1, 10, 10), direct);
  strictEqual(erasureUnavailable(0.1, 10, 20) < erasureUnavailable(0.1, 10, 10), true);
  strictEqual(erasureUnavailable(0.1, 10, 10) < erasureUnavailable(0.1, 10, 5), true);
});

Deno.test("a consensus group is down when a majority is offline", () => {
  near(quorumUnavailable(0.1, 1), 0.1);
  near(quorumUnavailable(0.1, 3), 3 * 0.01 * 0.9 + 0.001, 1e-12);
  near(quorumUnavailable(0.5, 3), 0.5, 1e-12);
  strictEqual(quorumUnavailable(0.1, 7) < quorumUnavailable(0.1, 5), true);
});

Deno.test("the smallest replication factor sits just past the target", () => {
  strictEqual(minReplicas(0.1, 1e9, 1), 10, "1e9 × 0.1^9 = 1 is not below 1");
  strictEqual(minReplicas(0.1, 1e9, 1.5), 9);
  strictEqual(minReplicas(0.5, 100, 1), 7, "100 / 2^7 < 1 <= 100 / 2^6");
  strictEqual(minReplicas(0, 1e9, 1), 1);
  throws(() => minReplicas(1, 1e9, 1), RangeError);
});

Deno.test("collision odds: about 2.7% for a billion 64-bit hashes, negligible at 256 bits", () => {
  near(collisionProbability(1e9, 64), 0.02674, 1e-3);
  const wide = collisionProbability(1e9, 256);
  strictEqual(wide > 0 && wide < 1e-50, true);
  strictEqual(collisionProbability(1, 64), 0);
});

Deno.test("storage: overheads, headroom and the replication it allows", () => {
  strictEqual(erasureOverhead(10, 5), 1.5);
  strictEqual(erasureOverhead(10, 20), 3);
  strictEqual(maxReplicasByStorage(10e15, 100e12), 100);
  strictEqual(expectedCount(1e9, 1e-3), 1e6);
});

Deno.test("values format with three significant digits, units and exponents", () => {
  strictEqual(formatValue(1e7, "count"), "10,000,000");
  strictEqual(formatValue(1.0000000000000007, "count"), "1");
  strictEqual(formatValue(0.0267363, "probability"), "0.0267");
  strictEqual(formatValue(4.336e-60, "probability"), "4.34 × 10^-60");
  strictEqual(formatValue(0, "probability"), "0");
  strictEqual(formatValue(1e11, "bytes"), "100 GB");
  strictEqual(formatValue(1e9, "bytes"), "1 GB");
  strictEqual(formatValue(100, "ratio"), "100x");
});

Deno.test("the table has a row per estimate and no pipe inside a cell", () => {
  const rows = estimatesTable().split("\n");
  strictEqual(rows.length, ESTIMATES.length + 2);
  strictEqual(rows.every((row) => row.split("|").length === 5), true);
});

Deno.test("a worker leaves mid-batch, and a shard loses its owner, by their share of a node's online period", () => {
  // ADR-0005's figures: a 7.25 s batch and a 30 s lease with a 10 s rebuild, online 36 hours.
  const online = 36 * 3_600;
  near(batchLossChance(7.25, online), 5.594e-5, 1e-3);
  strictEqual(ownerlessShare(30, 10, online), 40 / online);
  strictEqual(batchLossChance(100, 10), 1, "never above 1");
  strictEqual(ownerlessShare(30, 10, 20), 1);
});

Deno.test("docs/design.md carries exactly the table deno task estimates prints", async () => {
  const doc = await readRepoFile("docs/design.md");
  strictEqual(
    doc.includes(estimatesTable()),
    true,
    "rerun `deno task estimates` and paste its table into docs/design.md, Estimates",
  );
});
