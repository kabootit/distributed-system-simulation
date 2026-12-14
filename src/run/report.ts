/**
 * A run's report (ADR-0009), as markdown: what the run changed from the defaults, each metric
 * against its goal with its technique and validation, the crawl's tables, and the run's cost.
 */
import { limitsTable } from "../crawl/full_scale.ts";
import { crawlTable, effortTable } from "../crawl/scenarios.ts";
import { differences } from "./config.ts";
import type { CrawlLimits, FullScaleRun } from "../crawl/types/full_scale.ts";
import type { Metric, RunConfig, RunResults, Verdict } from "../model/types/schemas.ts";

/** How each verdict prints. */
const VERDICT: Record<Verdict, string> = {
  pass: "pass",
  fail: "**fail**",
  reported: "reported",
  notBuilt: "not built",
};

const whole = (value: number): string => Math.round(value).toLocaleString("en-US");

/** A metric's value or estimate, by its unit. */
export function formatMetric(value: number | null, unit: Metric["unit"]): string {
  if (value === null) return "none";
  if (unit === "share") return `${(100 * value).toFixed(value === 1 || value === 0 ? 0 : 4)}%`;
  if (unit === "seconds") return `${whole(value)} s`;
  if (unit === "bytes") return `${(value / 1e12).toFixed(3)} TB`;
  return whole(value);
}

/** The variables a run changed, as a table, or one line when it changed none. */
export function differencesTable(config: RunConfig): string {
  const changed = differences(config);
  return changed.length === 0 ? "Every variable is at its default." : [
    "| Variable | This run | Default |",
    "| --- | --- | --- |",
    ...changed.map(({ name, value, byDefault }) => `| \`${name}\` | ${value} | ${byDefault} |`),
  ].join("\n");
}

/** The metrics as a table: value, goal, verdict, estimate, technique and validation. */
export function metricsTable(metrics: Metric[]): string {
  return [
    "| Metric | Value | Goal | Result | Closed-form estimate | Technique | Validation |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...metrics.map((m) =>
      `| ${m.label} | ${formatMetric(m.value, m.unit)} | ${m.goal} | ${VERDICT[m.verdict]} | ${
        m.estimate === null ? "none" : `${formatMetric(m.estimate, m.unit)}: ${m.estimateNote}`
      } | ${m.technique} | ${m.validation} |`
    ),
  ].join("\n");
}

/** What the run cost the machine, as a table. */
export function costTable({ cost }: RunResults): string {
  return [
    "| Wall time | Highest resident memory | Events | Links a fetch found already seen | Waits for a fetch thread |",
    "| --- | --- | --- | --- | --- |",
    `| ${cost.wallSeconds.toFixed(1)} s | ${(cost.peakRssBytes / 1e9).toFixed(2)} GB | ${
      whole(cost.events)
    } | ${whole(cost.linksSeenAhead)} | ${whole(cost.fetchThreadWaits)} |`,
  ].join("\n");
}

/** A run's `report.md`. */
export function reportOf(
  config: RunConfig,
  results: RunResults,
  { run }: FullScaleRun,
  limits: CrawlLimits,
): string {
  const { platform } = results;
  const stopped = results.crawl.stoppedBy === null
    ? ""
    : ` The crawl passed its ${results.crawl.stoppedBy} and stopped.`;
  return [
    `# Run report: ${results.name}`,
    "",
    `Started ${results.startedAt} on ${platform.os} ${platform.arch}, Deno ${platform.deno}. ` +
    `**Result: ${results.pass ? "pass" : "fail"}.**${stopped}`,
    "",
    "## Configuration",
    "",
    "What this run changed from the defaults. `config.json`, beside this report, holds every " +
    "variable as the run resolved it:",
    "",
    differencesTable(config),
    "",
    "## Metrics",
    "",
    "Each number the run reports, against its goal, with the technique that produced it and the " +
    "validation behind it. A closed-form estimate sits beside a number where one exists:",
    "",
    metricsTable(results.metrics),
    "",
    "## Limits",
    "",
    "The run against the two hard limits on every run:",
    "",
    limitsTable(run.stats, limits),
    "",
    "## The crawl",
    "",
    "What the crawl had to get right, and what churn cost it:",
    "",
    crawlTable([run]),
    "",
    "What the crawl cost the simulation:",
    "",
    effortTable([run]),
    "",
    "## Cost",
    "",
    "What the run cost this machine. Unlike everything above, this part varies between runs of " +
    "one configuration:",
    "",
    costTable(results),
    "",
  ].join("\n");
}
