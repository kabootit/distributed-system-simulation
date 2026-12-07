/**
 * Permanent loss by proxy (ADR-0004): the rare event the plan names, all k copies of a chunk lost
 * at once. Each copy sits on a holder that churns by ADR-0002's model and comes back empty with
 * `returnEmptyShare`; a placeholder repair replaces a lost copy after `repairDelay`. The redundancy
 * and repair ADRs replace the repair; the three estimates stay:
 *
 * - direct simulation of whole chunk lifetimes, the reference, which sees losses only at raised
 *   rates;
 * - importance sampling of degraded episodes (from a first lost copy until every copy is back),
 *   with empty returns made likely inside the episode and each episode weighted by its likelihood
 *   ratio, which reaches the target rates;
 * - an approximate closed form, beside them.
 */
import { createStream, exponential } from "../sim/random.ts";
import { downtimeSampler, meanOnline, residualDowntime } from "../sim/fleet.ts";
import type { RandomStream } from "../sim/types/random.ts";
import type { LossModel, LossRate, SlotRun, SlotState } from "./types/loss.ts";

const SLOT: Record<SlotState, number> = { online: 0, offline: 1, repair: 2 };

/** Empty returns per unit time for one holder: each return, once per online-offline cycle. */
export function emptyReturnRate(model: LossModel): number {
  const { fleet } = model;
  return fleet.returnEmptyShare / (meanOnline(fleet) + fleet.offlineDuration);
}

/**
 * The approximate closed form: each copy alternates between held (lost at the empty-return rate
 * λ) and awaiting repair (for R), so a copy awaits repair a share q = λR / (1 + λR) of the time,
 * and loss comes when the last held copy goes while the other k - 1 await repair:
 * k × λ × (1 - q) × q^(k-1). It treats empty returns as a Poisson process, which they only
 * approach, so it sits beside the simulated rates rather than validating them.
 */
export function approximateLossRate(model: LossModel): LossRate {
  const lambda = emptyReturnRate(model);
  const q = repairShare(model);
  const rate = model.replicas * lambda * (1 - q) * q ** (model.replicas - 1);
  return { rate, standardError: 0, losses: 0, trials: 0 };
}

/** The share of time one copy awaits repair, under the closed form's Poisson approximation. */
function repairShare(model: LossModel): number {
  const lr = emptyReturnRate(model) * model.repairDelay;
  return lr / (1 + lr);
}

/**
 * A holder in its long-run state, as churn starts its nodes: offline with the offline fraction,
 * partway through that period; online otherwise, with an exponential remaining uptime.
 */
function stationaryHolder(
  model: LossModel,
  stream: RandomStream,
  state: Uint8Array,
  next: Float64Array,
  slot: number,
): void {
  const { fleet } = model;
  const offline = stream.next() < fleet.offlineFraction;
  state[slot] = offline ? SLOT.offline : SLOT.online;
  next[slot] = offline ? residualDowntime(fleet, stream) : exponential(stream, meanOnline(fleet));
}

/**
 * Step a chunk's slots in time order until every copy is lost, `until` passes, or (with
 * `episode`) every copy is back. A return comes back empty with `emptyChance` in place of the true
 * share, and the weight collects the likelihood ratio of each such draw.
 */
function runSlots(
  model: LossModel,
  stream: RandomStream,
  state: Uint8Array,
  next: Float64Array,
  startLost: number,
  emptyChance: number,
  until: number,
  episode: boolean,
): SlotRun {
  const k = model.replicas;
  const share = model.fleet.returnEmptyShare;
  const uptime = meanOnline(model.fleet);
  const downtime = downtimeSampler(model.fleet, stream);
  let lost = startLost;
  let weight = 1;
  // A hot loop, one step per holder transition, kept as a loop like the churn loop (ADR-0002).
  for (;;) {
    let j = 0;
    for (let i = 1; i < k; i++) if (next[i] < next[j]) j = i;
    const t = next[j];
    if (t > until) return { lossTime: Infinity, end: until, weight };
    if (state[j] === SLOT.repair) {
      lost--;
      state[j] = SLOT.online;
      next[j] = t + exponential(stream, uptime);
      if (episode && lost === 0) return { lossTime: Infinity, end: t, weight };
    } else if (state[j] === SLOT.online) {
      state[j] = SLOT.offline;
      next[j] = t + downtime();
    } else {
      const empty = stream.next() < emptyChance;
      weight *= empty ? share / emptyChance : (1 - share) / (1 - emptyChance);
      if (empty && ++lost === k) return { lossTime: t, end: t, weight };
      state[j] = empty ? SLOT.repair : SLOT.online;
      next[j] = t + (empty ? model.repairDelay : exponential(stream, uptime));
    }
  }
}

/**
 * The reference: `paths` chunks, each from the long-run state for up to `horizon` or until its
 * loss. The rate is losses over exposure, the time the chunks spent at risk.
 */
export function directLossRate(
  model: LossModel,
  paths: number,
  horizon: number,
  seed: number,
): LossRate {
  const stream = createStream(seed, "loss");
  const k = model.replicas;
  const state = new Uint8Array(k);
  const next = new Float64Array(k);
  const runs = Array.from({ length: paths }, (): SlotRun => {
    for (let slot = 0; slot < k; slot++) stationaryHolder(model, stream, state, next, slot);
    return runSlots(model, stream, state, next, 0, model.fleet.returnEmptyShare, horizon, false);
  });
  const losses = runs.filter((r) => r.lossTime !== Infinity).length;
  const exposure = runs.reduce((sum, r) => sum + r.end, 0);
  return {
    rate: losses / exposure,
    standardError: Math.sqrt(losses) / exposure,
    losses,
    trials: paths,
  };
}

/**
 * Importance sampling of degraded episodes. An episode starts when one copy has just gone and the
 * other k - 1 holders sit in their long-run state, and ends when every copy is back or all are
 * lost. Inside it, a return comes back empty with `emptyChance`; each episode's weight undoes that
 * bias, so the mean of weight × lost estimates the chance an episode ends in loss. Episodes start
 * at the rate k × λ × (1 - q)^k (all copies held, then one goes), which turns that chance into a
 * rate; q comes from the closed form, a correction of order q.
 */
export function importanceLossRate(
  model: LossModel,
  episodes: number,
  emptyChance: number,
  seed: number,
): LossRate {
  const stream = createStream(seed, "loss");
  const k = model.replicas;
  const state = new Uint8Array(k);
  const next = new Float64Array(k);
  const weights = Float64Array.from({ length: episodes }, (): number => {
    state[0] = SLOT.repair;
    next[0] = model.repairDelay;
    for (let slot = 1; slot < k; slot++) stationaryHolder(model, stream, state, next, slot);
    const run = runSlots(model, stream, state, next, 1, emptyChance, Infinity, true);
    return run.lossTime === Infinity ? 0 : run.weight;
  });
  const mean = weights.reduce((a, b) => a + b, 0) / episodes;
  const meanSquare = weights.reduce((a, b) => a + b * b, 0) / episodes;
  const starts = k * emptyReturnRate(model) * (1 - repairShare(model)) ** k;
  return {
    rate: starts * mean,
    standardError: starts * Math.sqrt(Math.max(0, meanSquare - mean * mean) / episodes),
    losses: weights.filter((w) => w > 0).length,
    trials: episodes,
  };
}
