/**
 * The fleet (ADR-0002): node state as a struct of typed arrays, capacities spread lognormally and
 * scaled to the exact fleet total, and churn as an alternating renewal process per node, run on
 * the discrete-event queue.
 */
import { EventQueue } from "./event_queue.ts";
import { createStream, exponential, lognormal } from "./random.ts";
import type { QueuedEvent } from "./types/event_queue.ts";
import type { RandomStream } from "./types/random.ts";
import type {
  Churn,
  ChurnCounts,
  ChurnEvent,
  ChurnSnapshots,
  ChurnStats,
  Fleet,
  FleetConfig,
} from "./types/fleet.ts";

/** One second of virtual time, in microseconds. */
export const SECOND = 1_000_000;

/** One hour of virtual time, in microseconds. */
export const HOUR = 3_600 * SECOND;

/** One day of virtual time, in microseconds. */
export const DAY = 24 * HOUR;

/** The queue's numeric code for each churn event. */
export const CHURN_CODE: Record<ChurnEvent, number> = { goOffline: 0, goOnline: 1 };

/** ADR-0002's defaults at the target scale; each one is unvalidated against real devices. */
export const DEFAULT_FLEET: FleetConfig = {
  nodeCount: 100_000,
  offlineFraction: 0.1,
  offlineDuration: 4 * HOUR,
  offlineDistribution: "lognormal",
  offlineSpread: 1.5,
  returnEmptyShare: 0.001,
  fleetStorage: 10e15,
  nodeStorageSpread: 2,
  seed: 1,
};

/** A fleet with every node online and empty, its capacities drawn and scaled to `fleetStorage`. */
export function createFleet(config: FleetConfig): Fleet {
  const n = config.nodeCount;
  const storage = createStream(config.seed, "storage");
  const raw = Float64Array.from(
    { length: n },
    () => lognormal(storage, 1, config.nodeStorageSpread),
  );
  const scale = config.fleetStorage / raw.reduce((a, b) => a + b, 0);
  return {
    online: new Uint8Array(n).fill(1),
    capacity: raw.map((c) => c * scale),
    used: new Float64Array(n),
    nextTransition: new Float64Array(n),
    generation: new Uint32Array(n),
  };
}

/** Bytes the fleet's state holds. */
export function fleetBytes(fleet: Fleet): number {
  return [fleet.online, fleet.capacity, fleet.used, fleet.nextTransition, fleet.generation]
    .reduce((sum, a) => sum + a.byteLength, 0);
}

/** The mean online period that makes the long-run offline share equal `offlineFraction`. */
export function meanOnline(config: FleetConfig): number {
  return config.offlineDuration * (1 - config.offlineFraction) / config.offlineFraction;
}

/** A sampler for one offline period, by the configured distribution. */
export function downtimeSampler(config: FleetConfig, stream: RandomStream): () => number {
  return config.offlineDistribution === "lognormal"
    ? (): number => lognormal(stream, config.offlineDuration, config.offlineSpread)
    : (): number => exponential(stream, config.offlineDuration);
}

/**
 * What is left of the offline period a node is in at a random instant. A random instant falls in
 * long periods more often, so the period is drawn length-biased (a lognormal with the same spread
 * and its mean scaled by exp(sigma²)), and the instant falls uniformly within it. The remainder of
 * an exponential period is exponential again. Starting offline nodes here puts the fleet in its
 * long-run state from time 0 (ADR-0004 found the fresh-period start took days to settle).
 */
export function residualDowntime(config: FleetConfig, stream: RandomStream): number {
  const sigma = config.offlineSpread;
  return config.offlineDistribution === "lognormal"
    ? stream.next() * lognormal(stream, config.offlineDuration * Math.exp(sigma * sigma), sigma)
    : exponential(stream, config.offlineDuration);
}

/**
 * Start churn on a queue, which other protocols may share: each node starts in its long-run state,
 * offline with probability `offlineFraction` and partway through that period, with its first
 * transition queued. `apply` then handles one churn event: the node alternates online and offline
 * periods, and a return comes back empty with probability `returnEmptyShare`.
 */
export function startChurn(fleet: Fleet, config: FleetConfig, queue: EventQueue): Churn {
  const churn = createStream(config.seed, "churn");
  const downtime = downtimeSampler(config, churn);
  const uptimeMean = meanOnline(config);
  const counts: ChurnCounts = { offline: 0, returns: 0, returnsEmpty: 0 };

  const schedule = (node: number, time: number, code: number): void => {
    fleet.nextTransition[node] = time;
    queue.push(time, code, node);
  };

  // A loop: the start fills arrays node by node from one stream, in order.
  for (let node = 0; node < config.nodeCount; node++) {
    if (churn.next() < config.offlineFraction) {
      fleet.online[node] = 0;
      counts.offline++;
      schedule(node, residualDowntime(config, churn), CHURN_CODE.goOnline);
    } else {
      schedule(node, exponential(churn, uptimeMean), CHURN_CODE.goOffline);
    }
  }

  const apply = (event: QueuedEvent): void => {
    const node = event.node;
    if (event.kind === CHURN_CODE.goOffline) {
      fleet.online[node] = 0;
      counts.offline++;
      schedule(node, event.time + downtime(), CHURN_CODE.goOnline);
    } else {
      fleet.online[node] = 1;
      counts.offline--;
      counts.returns++;
      if (churn.next() < config.returnEmptyShare) {
        fleet.generation[node]++;
        fleet.used[node] = 0;
        counts.returnsEmpty++;
      }
      schedule(node, event.time + exponential(churn, uptimeMean), CHURN_CODE.goOffline);
    }
  };
  return { counts, apply };
}

/**
 * Run churn alone from time 0 to `until`. The offline share counts node-time from `warmup` on.
 * `snapshots`, when given, sees the fleet at fixed virtual times, at the cost of one comparison
 * per event.
 */
export function runChurn(
  fleet: Fleet,
  config: FleetConfig,
  until: number,
  warmup = 0,
  snapshots?: ChurnSnapshots,
): ChurnStats {
  const queue = new EventQueue(config.nodeCount);
  const churn = startChurn(fleet, config, queue);
  const counts = churn.counts;

  const event: QueuedEvent = { time: 0, kind: 0, node: 0 };
  let last = 0;
  let offlineNodeTime = 0;
  let events = 0;
  const accrue = (to: number): void => {
    const from = Math.max(last, warmup);
    if (to > from) offlineNodeTime += counts.offline * (to - from);
    last = to;
  };

  let nextSnapshot = snapshots?.first ?? Infinity;
  const snapshotsBefore = (time: number): void => {
    while (nextSnapshot <= time && nextSnapshot <= until) {
      snapshots!.take(nextSnapshot, counts.offline);
      nextSnapshot += snapshots!.every;
    }
  };

  // The simulation's hot path stays a loop: each step depends on the last.
  while (queue.popInto(event) && event.time <= until) {
    if (event.time > nextSnapshot) snapshotsBefore(event.time);
    accrue(event.time);
    events++;
    churn.apply(event);
  }
  snapshotsBefore(until);
  accrue(until);

  return {
    events,
    virtualTime: until,
    offlineShare: offlineNodeTime / (config.nodeCount * (until - warmup)),
    returns: counts.returns,
    returnsEmpty: counts.returnsEmpty,
    queueBytes: queue.bytes,
  };
}
