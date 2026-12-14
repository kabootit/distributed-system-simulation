/**
 * The shapes of data that crosses the process boundary (ADR-0009), each a Zod schema: the run
 * configuration that comes in from presets, config files and `--set`, and the results a run
 * writes out. Data enters and leaves typed here and nowhere else.
 *
 * The run configuration is one flat object under the project plan's names. It holds only the
 * variables that built code reads; each default comes from the constant the code already uses,
 * so there is no second copy. Durations are seconds here and virtual microseconds inside.
 */
import { z } from "jsr:@zod/zod@4";
import { DEFAULT_CORPUS, KINDS } from "../corpus/config.ts";
import { DEFAULT_RULES } from "../crawl/canonical.ts";
import { DEFAULT_CRAWL } from "../crawl/crawl.ts";
import { FETCH_THREADS, LOOP_THREADS } from "../crawl/full_scale.ts";
import { DEFAULT_FLEET, SECOND } from "../sim/fleet.ts";
import type { AssetKind } from "../corpus/types/config.ts";
import type { NotBuiltVariable, ParsedConfig, RunConfig } from "./types/schemas.ts";

/** A share of something: 0 to 1. */
const share = z.number().min(0).max(1);

/** One kind of asset in `fileSizeDistribution`: its share of assets and its lognormal size. */
const kindSchema = z.strictObject({
  share,
  /** Median size, in bytes. */
  medianSize: z.number().min(1).max(1e12),
  /** The lognormal spread of sizes. */
  spread: z.number().min(0).max(4),
});

const kindDefault = (kind: AssetKind): z.infer<typeof kindSchema> => ({
  share: DEFAULT_CORPUS.kinds[kind].share,
  medianSize: DEFAULT_CORPUS.kinds[kind].medianSize,
  spread: DEFAULT_CORPUS.kinds[kind].spread,
});

/** The run variables: every name, its range and its default. */
export const runConfigSchema = z.strictObject({
  // The fleet (ADR-0002).
  nodeCount: z.int().min(1).max(1_000_000).default(DEFAULT_FLEET.nodeCount),
  offlineFraction: z.number().min(0.001).max(0.9).default(DEFAULT_FLEET.offlineFraction),
  /** Mean length of one offline period, in seconds. */
  offlineDuration: z.number().min(1).max(30 * 86_400).default(
    DEFAULT_FLEET.offlineDuration / SECOND,
  ),
  offlineDistribution: z.enum(["lognormal", "exponential"]).default(
    DEFAULT_FLEET.offlineDistribution,
  ),
  offlineSpread: z.number().min(0.1).max(3).default(DEFAULT_FLEET.offlineSpread),
  returnEmptyShare: share.default(DEFAULT_FLEET.returnEmptyShare),
  /** Total storage across the fleet, in bytes. */
  fleetStorage: z.number().min(1e9).max(1e18).default(DEFAULT_FLEET.fleetStorage),
  nodeStorageSpread: z.number().min(0).max(4).default(DEFAULT_FLEET.nodeStorageSpread),

  // The corpus (ADR-0003).
  assetCount: z.int().min(1_000).max(2_000_000_000).default(DEFAULT_CORPUS.assetCount),
  /** File sizes and the corpus's total, in bytes. */
  fileSizeMin: z.int().min(1).max(1e9).default(DEFAULT_CORPUS.fileSizeMin),
  fileSizeMax: z.int().min(1).max(1e12).default(DEFAULT_CORPUS.fileSizeMax),
  corpusSizeMax: z.number().min(1).max(1e18).default(DEFAULT_CORPUS.corpusSizeMax),
  fileSizeDistribution: z.strictObject({
    page: kindSchema,
    image: kindSchema,
    document: kindSchema,
    audio: kindSchema,
    video: kindSchema,
  }).default({
    page: kindDefault("page"),
    image: kindDefault("image"),
    document: kindDefault("document"),
    audio: kindDefault("audio"),
    video: kindDefault("video"),
  }),
  duplicateContentShare: share.default(DEFAULT_CORPUS.duplicateContentShare),
  externalLinkShare: share.default(DEFAULT_CORPUS.externalLinkShare),
  outOfScopeShare: share.default(DEFAULT_CORPUS.outOfScopeShare),
  brokenResponseShare: share.default(DEFAULT_CORPUS.brokenResponseShare),
  noisyUrlShare: share.default(DEFAULT_CORPUS.noisyUrlShare),
  orphanShare: z.number().min(0).max(0.5).default(DEFAULT_CORPUS.orphanShare),
  typeMismatchShare: share.default(DEFAULT_CORPUS.typeMismatchShare),
  pageFanout: z.int().min(2).max(1_000).default(DEFAULT_CORPUS.pageFanout),
  crossLinksPerPage: z.int().min(0).max(1_000).default(DEFAULT_CORPUS.crossLinksPerPage),

  // The crawl (ADR-0005 to ADR-0007).
  frontierShards: z.int().min(1).max(65_535).default(DEFAULT_CRAWL.shards),
  crawlBatchSize: z.int().min(1).max(512).default(DEFAULT_CRAWL.batchSize),
  /** Leases and the snapshot interval, in seconds. */
  batchLease: z.number().min(1).max(3_600).default(DEFAULT_CRAWL.batchLease / SECOND),
  shardLease: z.number().min(1).max(3_600).default(DEFAULT_CRAWL.shardLease / SECOND),
  coordinationGroupSize: z.int().min(1).max(99).default(DEFAULT_CRAWL.groupSize),
  snapshotInterval: z.number().min(0.1).max(3_600).default(DEFAULT_CRAWL.snapshotEvery / SECOND),
  crawlDepthLimit: z.int().min(1).max(254).default(DEFAULT_RULES.depthLimit),
  crawlDisallow: z.array(z.string().regex(/^\/[a-z0-9/_.-]*$/)).max(64).default(
    DEFAULT_RULES.disallow,
  ),

  // The run.
  seed: z.int().min(0).max(2 ** 32 - 1).default(DEFAULT_CORPUS.seed),
  /** The share of URLs the crawl also fetches by text (ADR-0004, ADR-0008). */
  sliceShare: share.default(DEFAULT_CRAWL.sampleShare),
  loopThreads: z.int().min(1).max(64).default(LOOP_THREADS),
  fetchThreads: z.int().min(0).max(64).default(FETCH_THREADS),
}).refine(
  (config) => config.fileSizeMin <= config.fileSizeMax,
  { path: ["fileSizeMin"], message: "must not exceed fileSizeMax" },
).refine(
  (config) =>
    Math.abs(
      KINDS.reduce((sum, kind) => sum + config.fileSizeDistribution[kind].share, 0) - 1,
    ) < 1e-9,
  { path: ["fileSizeDistribution"], message: "the five shares must add up to 1" },
).refine(
  // The mess shares are parts of one page's out-links, and must leave room for real links.
  (config) =>
    config.externalLinkShare + config.outOfScopeShare + config.brokenResponseShare +
        config.noisyUrlShare < 0.9,
  { path: ["externalLinkShare"], message: "the four mess shares together must stay below 0.9" },
);

/**
 * Variables the project plan names whose code does not exist yet. Each arrives with the ADR that
 * decides it; until then a configuration that names one fails, and says why.
 */
export const NOT_BUILT: NotBuiltVariable[] = [
  "replicationFactor",
  "chunkSize",
  "smallObjectPackSize",
  "serveDuration",
  "corruptionRate",
  "fidelity",
];

/** One problem with a configuration, naming the variable. */
function problemOf(issue: z.core.$ZodIssue): string[] {
  if (issue.code === "unrecognized_keys") {
    return issue.keys.map((key) =>
      (NOT_BUILT as string[]).includes(key)
        ? `${key}: not built yet; it arrives with the ADR that decides it`
        : `${key}: not a run variable`
    );
  }
  return [`${issue.path.join(".") || "the configuration"}: ${issue.message}`];
}

/**
 * Check a configuration that came from outside: every variable known, typed and in range, with
 * each default filled in. The problems name their variables.
 */
export function parseConfig(input: unknown): ParsedConfig {
  const parsed = runConfigSchema.safeParse(input);
  return parsed.success
    ? { ok: true as const, config: parsed.data }
    : { ok: false as const, problems: parsed.error.issues.flatMap(problemOf) };
}

/** Every run variable at its default. */
export function defaultConfig(): RunConfig {
  return runConfigSchema.parse({});
}

/** The metrics a run reports: task C's, and the checks that validate the crawl's numbers. */
export const METRIC_IDS = [
  "crawlCompleteness",
  "completionSignal",
  "duplicateFetches",
  "textDisagreements",
  "bytesFetched",
  "ownerlessShardTime",
  "durability",
  "recoveryTime",
  "readAvailability",
  "readTailLatency",
] as const;

/** What a metric's value counts, which decides how a report prints it. */
export const METRIC_UNITS = ["share", "seconds", "count", "bytes"] as const;

/** A count of things. */
const count = z.number().min(0);

/**
 * One reported number, with what makes it count (docs/rules/verify-derived-values.md): the
 * technique that produced it and the validation behind it.
 */
export const metricSchema = z.strictObject({
  id: z.enum(METRIC_IDS),
  label: z.string().min(1),
  /** The measured value, or null for a metric no run can measure yet. */
  value: z.number().nullable(),
  unit: z.enum(METRIC_UNITS),
  goal: z.string().min(1),
  /** `reported` marks a number with no goal to pass; `notBuilt`, a metric whose code does not exist. */
  verdict: z.enum(["pass", "fail", "reported", "notBuilt"]),
  technique: z.string().min(1),
  validation: z.string().min(1),
  /** A closed-form estimate of the same quantity, where one exists, and what it assumes. */
  estimate: z.number().nullable(),
  estimateNote: z.string(),
});

/** What a run writes as `results.json`. */
export const resultsSchema = z.strictObject({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,40}$/),
  /** When the run started, as an ISO 8601 instant. */
  startedAt: z.iso.datetime(),
  platform: z.strictObject({ os: z.string(), arch: z.string(), deno: z.string() }),
  /** Whether every metric with a goal met it, inside both limits. */
  pass: z.boolean(),
  metrics: z.array(metricSchema),
  /** The crawl's counts; the same configuration and seed give the same ones. */
  crawl: z.strictObject({
    reachable: count,
    assetsDone: count,
    unfinished: count,
    fetches: count,
    duplicateFetches: z.number(),
    storedOther: count,
    otherUrls: count,
    deepestAsset: count,
    batches: count,
    batchesExpired: count,
    ownerChanges: count,
    groupRetries: count,
    linksSent: count,
    linksReceived: count,
    sampled: count,
    mismatches: count,
    bytesFetched: count,
    /** The completion signal's virtual time in seconds, or null when none came. */
    completedAtSeconds: z.number().nullable(),
    stoppedBy: z.enum(["wallLimit", "memoryLimit"]).nullable(),
  }),
  limits: z.strictObject({ wallSeconds: z.number(), memoryBytes: z.number() }),
  /** What the run cost the machine; this part varies between runs of one configuration. */
  cost: z.strictObject({
    wallSeconds: z.number().min(0),
    peakRssBytes: z.number().min(0),
    events: count,
    linksSeenAhead: count,
    fetchThreadWaits: count,
  }),
});
