/**
 * The checks that let a proxy's numbers count (ADR-0004): each technique against its reference
 * within 5 standard errors, wherever the expected count is large enough to check. A count too
 * small to check leaves the number to exact analysis, as docs/rules/verify-derived-values.md asks.
 */
import { formatValue } from "../analysis/estimates.ts";
import { DAY, HOUR } from "../sim/fleet.ts";
import type { FleetConfig } from "../sim/types/fleet.ts";
import { countStandardError, exactUnreadable } from "./availability.ts";
import { approximateLossRate, directLossRate, importanceLossRate } from "./loss.ts";
import type { LossModel, LossRate } from "./types/loss.ts";
import type {
  AvailabilityRow,
  AvailabilitySnapshot,
  LossRates,
  LossRow,
  LossSetting,
  SnapshotCounts,
} from "./types/validation.ts";

/** The agreement every check asks for, in standard errors. */
export const TOLERANCE = 5;

/** The smallest expected count a check accepts: below it the normal approximation fails. */
export const MIN_EXPECTED = 10;

/** One year of virtual time, in microseconds. */
export const YEAR = 365 * DAY;

/** The largest of some gaps, or undefined when none was checkable. */
function largest(gaps: (number | undefined)[]): number | undefined {
  const known = gaps.filter((g): g is number => g !== undefined);
  return known.length === 0 ? undefined : Math.max(...known);
}

/** A count's gap from its expectation in standard errors, if the expectation is checkable. */
function countGap(observed: number, trials: number, p: number): number | undefined {
  const expected = trials * p;
  return expected < MIN_EXPECTED
    ? undefined
    : Math.abs(observed - expected) / countStandardError(trials, p);
}

/** Scan, sample, exact analysis and closed form for each k from 1 to `maxK`, over snapshots. */
export function availabilityRows(
  snapshots: AvailabilitySnapshot[],
  offlineFraction: number,
  maxK: number,
): AvailabilityRow[] {
  return Array.from({ length: maxK }, (_, i): AvailabilityRow => {
    const k = i + 1;
    const per = snapshots.map((s): SnapshotCounts => {
      const p = exactUnreadable(s.offline, s.nodes, k);
      return {
        scanned: s.scan.atLeast[k],
        exact: s.scan.chunks * p,
        sampled: s.sample.atLeast[k] * s.scan.chunks / s.sample.chunks,
        closedForm: s.scan.chunks * offlineFraction ** k,
        scanGap: countGap(s.scan.atLeast[k], s.scan.chunks, p),
        sampleGap: countGap(s.sample.atLeast[k], s.sample.chunks, p),
      };
    });
    const sum = (pick: (r: SnapshotCounts) => number): number =>
      per.reduce((a, r) => a + pick(r), 0);
    const scanGap = largest(per.map((r) => r.scanGap));
    const sampleGap = largest(per.map((r) => r.sampleGap));
    const worst = largest([scanGap, sampleGap]);
    return {
      k,
      scanned: sum((r) => r.scanned),
      exact: sum((r) => r.exact),
      sampled: sum((r) => r.sampled),
      closedForm: sum((r) => r.closedForm),
      scanGap,
      sampleGap,
      pass: worst === undefined ? undefined : worst <= TOLERANCE,
    };
  });
}

/** How long each direct-simulation path may run. */
export const HORIZON = 10 * YEAR;

/** The chance of an empty return inside an importance-sampled episode. */
export const EPISODE_EMPTY_CHANCE = 0.5;

/**
 * The permanent-loss settings ADR-0004 cites: raised rates, where direct simulation sees enough
 * losses to check importance sampling, then the target rates, where it sees none. The repair
 * delays are placeholders until the repair ADR.
 */
export const RAISED_RATES: LossRates = {
  label: "raised: 5% empty, 12 h repair",
  returnEmptyShare: 0.05,
  repairDelay: 12 * HOUR,
};
export const TARGET_RATES: LossRates = {
  label: "target: 0.1% empty, 1 h repair",
  returnEmptyShare: 0.001,
  repairDelay: HOUR,
};

/** One setting: rates, k, direct-simulation paths (0 for none) and importance-sampled episodes. */
export function lossSetting(
  rates: LossRates,
  replicas: number,
  paths: number,
  episodes: number,
): LossSetting {
  const { label, ...rest } = rates;
  return { name: `${label}, k = ${replicas}`, ...rest, replicas, paths, episodes };
}

export const LOSS_SETTINGS: LossSetting[] = [
  lossSetting(RAISED_RATES, 2, 2_000, 100_000),
  lossSetting(RAISED_RATES, 3, 20_000, 1_000_000),
  lossSetting(TARGET_RATES, 2, 0, 1_000_000),
  lossSetting(TARGET_RATES, 3, 0, 10_000_000),
  lossSetting(TARGET_RATES, 4, 0, 10_000_000),
];

/** Permanent loss at one setting: direct simulation (if any), importance sampling, closed form. */
export function lossRow(setting: LossSetting, fleet: FleetConfig): LossRow {
  const model: LossModel = {
    fleet: { ...fleet, returnEmptyShare: setting.returnEmptyShare },
    replicas: setting.replicas,
    repairDelay: setting.repairDelay,
  };
  const direct = setting.paths === 0
    ? undefined
    : directLossRate(model, setting.paths, HORIZON, fleet.seed);
  const start = performance.now();
  const importance = importanceLossRate(
    model,
    setting.episodes,
    EPISODE_EMPTY_CHANCE,
    fleet.seed + 1,
  );
  const importanceSeconds = (performance.now() - start) / 1000;
  const gap = direct === undefined || direct.losses < MIN_EXPECTED
    ? undefined
    : Math.abs(direct.rate - importance.rate) /
      Math.hypot(direct.standardError, importance.standardError);
  return {
    setting: setting.name,
    direct,
    importance,
    importanceSeconds,
    approximate: approximateLossRate(model),
    gap,
    pass: gap === undefined ? undefined : gap <= TOLERANCE,
  };
}

/** A check's result as the tables show it. */
function result(pass: boolean | undefined, unchecked: string): string {
  return pass === undefined ? unchecked : pass ? "pass" : "**fail**";
}

/** A gap in standard errors, or a dash. */
function gapText(gap: number | undefined): string {
  return gap === undefined ? "-" : gap.toFixed(2);
}

/** The availability rows as a markdown table. */
export function availabilityTable(rows: AvailabilityRow[]): string {
  return [
    "| k | Scanned, every chunk | Exact analysis | Sampled, scaled | Closed form, N × f^k | Largest gap, scan (SE) | Largest gap, sample (SE) | Result |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((r) =>
      `| ${r.k} | ${r.scanned.toLocaleString("en-US")} | ${formatValue(r.exact, "count")} | ${
        formatValue(r.sampled, "count")
      } | ${formatValue(r.closedForm, "count")} | ${gapText(r.scanGap)} | ${
        gapText(r.sampleGap)
      } | ${result(r.pass, "too rare to check; exact analysis")} |`
    ),
  ].join("\n");
}

/** A loss rate per billion chunks per year, with its standard error and count when it has one. */
function rateText(rate: LossRate | undefined): string {
  if (rate === undefined) return "-";
  const scale = 1e9 * YEAR;
  const value = formatValue(rate.rate * scale, "count");
  return rate.trials === 0
    ? value
    : `${value} ± ${formatValue(rate.standardError * scale, "count")} (${
      rate.losses.toLocaleString("en-US")
    } of ${rate.trials.toLocaleString("en-US")})`;
}

/** The loss rows as a markdown table, in chunks lost per billion per year. */
export function lossTable(rows: LossRow[]): string {
  return [
    "| Setting | Direct simulation (losses of paths) | Importance sampling (losses of episodes) | Closed form | Gap (SE) | Result |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows.map((r) =>
      `| ${r.setting} | ${rateText(r.direct)} | ${rateText(r.importance)} | ${
        rateText(r.approximate)
      } | ${gapText(r.gap)} | ${result(r.pass, "no direct reference")} |`
    ),
  ].join("\n");
}
