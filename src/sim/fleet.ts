/**
 * The fleet (ADR-0002): node state as a struct of typed arrays, capacities spread lognormally and
 * scaled to the exact fleet total, and churn as an alternating renewal process per node, run on
 * the discrete-event queue.
 */
import { EventQueue } from "./event_queue.ts";
import { createStream, exponential, lognormal } from "./random.ts";
import type { QueuedEvent } from "./types/event_queue.ts";
import type { RandomStream } from "./types/random.ts";
import type { ChurnEvent, ChurnSnapshots, ChurnStats, Fleet, FleetConfig } from "./types/fleet.ts";

/** One hour of virtual time, in microseconds. */
export const HOUR = 3_600_000_000;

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
 * Run churn from time 0 to `until`: each node starts in its long-run state, offline with
 * probability `offlineFraction` and partway through that period, then alternates online and
 * offline periods; a return comes back empty with probability `returnEmptyShare`. The offline
 * share counts node-time from `warmup` on. `snapshots`, when given, sees the fleet at fixed
 * virtual times, at the cost of one comparison per event.
 */
export function runChurn(
  fleet: Fleet,
  config: FleetConfig,
  until: number,
  warmup = 0,
  snapshots?: ChurnSnapshots,
): ChurnStats {
  const n = config.nodeCount;
  const churn = createStream(config.seed, "churn");
  const downtime = downtimeSampler(config, churn);
  const uptimeMean = meanOnline(config);
  const queue = new EventQueue(n);

  const schedule = (node: number, time: number, code: number): void => {
    fleet.nextTransition[node] = time;
    queue.push(time, code, node);
  };

  // The loops below stay loops: the start fills arrays node by node from one stream, in order,
  // and the event loop is the simulation's hot path, where each step depends on the last.
  let offlineCount = 0;
  for (let node = 0; node < n; node++) {
    if (churn.next() < config.offlineFraction) {
      fleet.online[node] = 0;
      offlineCount++;
      schedule(node, residualDowntime(config, churn), CHURN_CODE.goOnline);
    } else {
      schedule(node, exponential(churn, uptimeMean), CHURN_CODE.goOffline);
    }
  }

  const event: QueuedEvent = { time: 0, kind: 0, node: 0 };
  let last = 0;
  let offlineNodeTime = 0;
  let events = 0;
  let returns = 0;
  let returnsEmpty = 0;
  const accrue = (to: number): void => {
    const from = Math.max(last, warmup);
    if (to > from) offlineNodeTime += offlineCount * (to - from);
    last = to;
  };

  let nextSnapshot = snapshots?.first ?? Infinity;
  const snapshotsBefore = (time: number): void => {
    while (nextSnapshot <= time && nextSnapshot <= until) {
      snapshots!.take(nextSnapshot, offlineCount);
      nextSnapshot += snapshots!.every;
    }
  };

  while (queue.popInto(event) && event.time <= until) {
    if (event.time > nextSnapshot) snapshotsBefore(event.time);
    accrue(event.time);
    events++;
    const node = event.node;
    if (event.kind === CHURN_CODE.goOffline) {
      fleet.online[node] = 0;
      offlineCount++;
      schedule(node, event.time + downtime(), CHURN_CODE.goOnline);
    } else {
      fleet.online[node] = 1;
      offlineCount--;
      returns++;
      if (churn.next() < config.returnEmptyShare) {
        fleet.generation[node]++;
        fleet.used[node] = 0;
        returnsEmpty++;
      }
      schedule(node, event.time + exponential(churn, uptimeMean), CHURN_CODE.goOffline);
    }
  }
  snapshotsBefore(until);
  accrue(until);

  return {
    events,
    virtualTime: until,
    offlineShare: offlineNodeTime / (n * (until - warmup)),
    returns,
    returnsEmpty,
    queueBytes: queue.bytes,
  };
}
