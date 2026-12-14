/** Types for src/model/schemas.ts: the shapes its Zod schemas define. */
import type { z } from "jsr:@zod/zod@4";
import type { metricSchema, resultsSchema, runConfigSchema } from "../schemas.ts";

/** A run's configuration: every run variable, with its default filled in. */
export type RunConfig = z.infer<typeof runConfigSchema>;

/** A configuration as someone writes it: any of the variables, the rest left to their defaults. */
export type ConfigInput = z.input<typeof runConfigSchema>;

/** One reported number, with its technique and validation. */
export type Metric = z.infer<typeof metricSchema>;

/** What a metric is called in code. */
export type MetricId = Metric["id"];

/** How a metric stands against its goal. */
export type Verdict = Metric["verdict"];

/** What a run writes as `results.json`. */
export type RunResults = z.infer<typeof resultsSchema>;

/** The name of a run variable. */
export type RunVariable = keyof RunConfig;

/** A run variable the project plan names that no code reads yet. */
export type NotBuiltVariable =
  | "replicationFactor"
  | "chunkSize"
  | "smallObjectPackSize"
  | "serveDuration"
  | "corruptionRate"
  | "fidelity";

/** A configuration from outside, checked: the configuration, or what is wrong with it. */
export type ParsedConfig =
  | { ok: true; config: RunConfig }
  | { ok: false; problems: string[] };
