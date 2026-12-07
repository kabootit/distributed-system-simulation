/** Types for src/proxy/validation.ts. */
import type { UnreadableCounts } from "./availability.ts";
import type { LossRate } from "./loss.ts";

/** One instant of the fleet: how many nodes were offline, and the chunks counted two ways. */
export interface AvailabilitySnapshot {
  offline: number;
  nodes: number;
  scan: UnreadableCounts;
  sample: UnreadableCounts;
}

/** One replication factor at one snapshot: each technique's count, and the gaps it checks. */
export interface SnapshotCounts {
  scanned: number;
  exact: number;
  sampled: number;
  closedForm: number;
  scanGap: number | undefined;
  sampleGap: number | undefined;
}

/** One replication factor across every snapshot: each technique's count, and their agreement. */
export interface AvailabilityRow {
  k: number;
  /** Unreadable chunks the scans found, summed over snapshots. */
  scanned: number;
  /** The exact analysis's expected count, summed over snapshots. */
  exact: number;
  /** The samples' estimate, scaled to the scanned chunks, summed over snapshots. */
  sampled: number;
  /** The closed form, chunks × f^k per snapshot, from the target offline fraction. */
  closedForm: number;
  /** The largest gap at one snapshot between scan and exact, in standard errors. */
  scanGap: number | undefined;
  /** The same for sample against exact. */
  sampleGap: number | undefined;
  /** Every checkable gap within tolerance; undefined when every expected count was too small. */
  pass: boolean | undefined;
}

/** A pair of rates the permanent-loss check runs at, with a label for the table. */
export interface LossRates {
  label: string;
  returnEmptyShare: number;
  repairDelay: number;
}

/** One setting of the permanent-loss check, and how much work each estimate gets. */
export interface LossSetting {
  name: string;
  returnEmptyShare: number;
  repairDelay: number;
  replicas: number;
  /** Chunk lifetimes for direct simulation, each up to the horizon; 0 skips it. */
  paths: number;
  episodes: number;
}

/** Permanent loss at one setting: each estimate, and whether direct and importance agree. */
export interface LossRow {
  setting: string;
  direct: LossRate | undefined;
  importance: LossRate;
  /** Wall time importance sampling took, in seconds. */
  importanceSeconds: number;
  approximate: LossRate;
  /** Direct against importance sampling, in combined standard errors. */
  gap: number | undefined;
  pass: boolean | undefined;
}
