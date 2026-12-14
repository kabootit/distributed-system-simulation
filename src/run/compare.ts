/**
 * Runs side by side (ADR-0009): the variables that differ between them, then each metric in
 * every run with its change from the first. A run comes back from its folder through the same
 * schemas that checked it on the way out, so a folder that is no run is refused.
 */
import { parseConfig, resultsSchema } from "../model/schemas.ts";
import { formatMetric } from "./report.ts";
import type { Metric, RunVariable } from "../model/types/schemas.ts";
import type { LoadedRun, LoadResult } from "./types/compare.ts";

/** A run folder's name: its time, then its run name. */
export const RUN_FOLDER = /^[0-9]{8}-[0-9]{6}-[a-z0-9][a-z0-9-]{0,40}$/;

/** JSON text as a value, or undefined when it is not JSON. */
function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Read a run back from the text of its `config.json` and `results.json`. */
export function loadRun(folder: string, configText: string, resultsText: string): LoadResult {
  if (!RUN_FOLDER.test(folder)) {
    return { ok: false as const, problems: [`${folder}: not a run folder's name`] };
  }
  const config = parseConfig(json(configText));
  const results = resultsSchema.safeParse(json(resultsText));
  const problems = [
    ...(config.ok ? [] : config.problems.map((problem) => `${folder}/config.json: ${problem}`)),
    ...(results.success
      ? []
      : results.error.issues.map((issue) =>
        `${folder}/results.json: ${issue.path.join(".") || "the results"}: ${issue.message}`
      )),
  ];
  return config.ok && results.success
    ? { ok: true as const, run: { folder, config: config.config, results: results.data } }
    : { ok: false as const, problems };
}

/** The variables on which the runs do not all agree, each with its value in every run. */
export function differingVariables(runs: LoadedRun[]): [RunVariable, string[]][] {
  const names = Object.keys(runs[0].config) as RunVariable[];
  return names.flatMap((name): [RunVariable, string[]][] => {
    const values = runs.map((run) => JSON.stringify(run.config[name]));
    return values.every((value) => value === values[0]) ? [] : [[name, values]];
  });
}

/**
 * How a value moved from the first run's: points for a share, a percentage for anything else,
 * and nothing where either run has no value or the two are equal.
 */
export function change(from: number | null, to: number | null, unit: Metric["unit"]): string {
  if (from === null || to === null || from === to) return "";
  const sign = to > from ? "+" : "-";
  if (unit === "share") return ` (${sign}${(100 * Math.abs(to - from)).toFixed(4)} points)`;
  return from === 0 ? ` (${sign})` : ` (${sign}${(100 * Math.abs(to / from - 1)).toFixed(1)}%)`;
}

const row = (cells: string[]): string => `| ${cells.join(" | ")} |`;

/** The comparison of two or more runs, as markdown. The first run is the baseline. */
export function compareReport(runs: LoadedRun[]): string {
  const folders = runs.map((run) => `\`${run.folder}\``);
  const rule = (columns: number): string => row(Array.from({ length: columns }, () => "---"));
  const differing = differingVariables(runs);
  const [first] = runs;
  return [
    `# Comparison of ${runs.length} runs`,
    "",
    "The runs, in the order given. Changes are from the first:",
    "",
    row(["Run", "Started", "Result"]),
    rule(3),
    ...runs.map((run, i) =>
      row([folders[i], run.results.startedAt, run.results.pass ? "pass" : "**fail**"])
    ),
    "",
    "## Variables that differ",
    "",
    ...(differing.length === 0 ? ["No variable differs between these runs."] : [
      "Every run variable on which the runs do not all agree:",
      "",
      row(["Variable", ...folders]),
      rule(folders.length + 1),
      ...differing.map(([name, values]) => row([`\`${name}\``, ...values])),
    ]),
    "",
    "## Metrics",
    "",
    "Each metric in every run, with its result:",
    "",
    row(["Metric", ...folders]),
    rule(folders.length + 1),
    ...first.results.metrics.map((metric, m) =>
      row([
        metric.label,
        ...runs.map((run, i) => {
          const here = run.results.metrics[m];
          const moved = i === 0 ? "" : change(metric.value, here.value, here.unit);
          return here.verdict === "notBuilt"
            ? "not built"
            : `${formatMetric(here.value, here.unit)}${moved}, ${
              here.verdict === "fail" ? "**fail**" : here.verdict
            }`;
        }),
      ])
    ),
    "",
    "## Cost",
    "",
    "What each run cost this machine:",
    "",
    row(["Run", "Wall time", "Highest resident memory", "Events"]),
    rule(4),
    ...runs.map((run, i) =>
      row([
        folders[i],
        `${run.results.cost.wallSeconds.toFixed(1)} s`,
        `${(run.results.cost.peakRssBytes / 1e9).toFixed(2)} GB`,
        Math.round(run.results.cost.events).toLocaleString("en-US"),
      ])
    ),
    "",
  ].join("\n");
}
