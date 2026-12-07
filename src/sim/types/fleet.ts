/** Types for src/sim/fleet.ts. */
import type { QueuedEvent } from "./event_queue.ts";

/** How long a node stays offline: heavy-tailed by default, exponential to match closed form. */
export type DowntimeDistribution = "lognormal" | "exponential";

/** The events churn schedules. */
export type ChurnEvent = "goOffline" | "goOnline";

/**
 * The fleet's run variables (docs/plans/2026-11-30-project-plan.md, "Run variables"), with the
 * defaults ADR-0002 sets. Times are virtual microseconds; sizes are bytes.
 */
export interface FleetConfig {
  nodeCount: number;
  /** Long-run share of nodes offline. */
  offlineFraction: number;
  /** Mean length of one offline period. */
  offlineDuration: number;
  offlineDistribution: DowntimeDistribution;
  /** The lognormal sigma of offline periods, when `offlineDistribution` is `lognormal`. */
  offlineSpread: number;
  /** Share of returns that come back with no data. */
  returnEmptyShare: number;
  /** Total storage across the fleet. */
  fleetStorage: number;
  /** The lognormal sigma of node capacities. */
  nodeStorageSpread: number;
  seed: number;
}

/** The fleet's state, one typed array per field and one slot per node. */
export interface Fleet {
  /** 1 while the node is online, 0 while offline. */
  online: Uint8Array;
  capacity: Float64Array;
  used: Float64Array;
  /** When the node next goes offline or comes back. */
  nextTransition: Float64Array;
  /** Increments each time the node returns empty, so an old holder record no longer matches. */
  generation: Uint32Array;
}

/**
 * Looks at the fleet at fixed virtual times during a churn run: at `first`, then every `every`,
 * up to the run's end. `take` sees the state after every event at or before that time.
 */
export interface ChurnSnapshots {
  first: number;
  every: number;
  /** Receives the snapshot's time and how many nodes are offline then; reads `fleet.online`. */
  take: (time: number, offlineCount: number) => void;
}

/** Churn's running counts, updated in place as events apply. */
export interface ChurnCounts {
  /** Nodes offline now. */
  offline: number;
  returns: number;
  returnsEmpty: number;
}

/** Churn started on a queue: its counts, and the handler for each of its events. */
export interface Churn {
  counts: ChurnCounts;
  apply: (event: QueuedEvent) => void;
}

/** What a churn run observed. */
export interface ChurnStats {
  events: number;
  /** Virtual time covered, in microseconds. */
  virtualTime: number;
  /** Node-time spent offline over total node-time: the observed offline share. */
  offlineShare: number;
  returns: number;
  returnsEmpty: number;
  /** Bytes the event queue's arrays held at the end. */
  queueBytes: number;
}
