/** Types for src/proxy/loss.ts. */
import type { FleetConfig } from "../../sim/types/fleet.ts";

/**
 * A chunk's copies under churn, with a placeholder repair: a copy lost to an empty return comes
 * back on a fresh online node after `repairDelay`. The chunk is lost when every copy is gone at once.
 */
export interface LossModel {
  /** The churn of each holder (ADR-0002): uptimes, downtimes, `returnEmptyShare`. */
  fleet: FleetConfig;
  /** k: copies per chunk, each on its own holder. */
  replicas: number;
  /** Virtual microseconds from a copy's loss to its replacement. */
  repairDelay: number;
}

/** What one copy's slot is doing: its holder online or offline, or the copy awaiting repair. */
export type SlotState = "online" | "offline" | "repair";

/** How a run of a chunk's slots ended. */
export interface SlotRun {
  /** When the last copy went, or Infinity if none did. */
  lossTime: number;
  /** When the run stopped: the loss, the end of the episode, or `until`. */
  end: number;
  /** The likelihood ratio of the run's empty-return draws: 1 when `emptyChance` is the true share. */
  weight: number;
}

/** A rate of permanent loss, per chunk per virtual microsecond, with how it was estimated. */
export interface LossRate {
  rate: number;
  /** One standard error of `rate`; 0 for the closed form. */
  standardError: number;
  /** Paths or episodes that ended in loss. */
  losses: number;
  /** Paths or episodes run. */
  trials: number;
}
