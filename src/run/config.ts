/**
 * A run's configuration from its layers (ADR-0009): the defaults, then a preset, then a config
 * file, then `--set` overrides, each layer winning over the ones before it. The schema checks
 * the result (src/model/schemas.ts), and `resolve` turns it into what the engine takes.
 */
import { DEFAULT_CORPUS } from "../corpus/config.ts";
import { DEFAULT_RULES } from "../crawl/canonical.ts";
import { DEFAULT_CRAWL } from "../crawl/crawl.ts";
import { defaultConfig, parseConfig } from "../model/schemas.ts";
import { DEFAULT_FLEET, SECOND } from "../sim/fleet.ts";
import { DEFAULT_PRESET, isPreset, PRESET_NAMES, PRESETS } from "./presets.ts";
import type { AssetKind, KindSpec } from "../corpus/types/config.ts";
import type { CrawlSetup } from "../crawl/types/full_scale.ts";
import type { ParsedConfig, RunConfig, RunVariable } from "../model/types/schemas.ts";
import type { ArgsResult, Difference, SetResult } from "./types/config.ts";
import type { PresetName } from "./types/presets.ts";

/** A variable's name in `--set`: letters and digits, with dots into a nested variable. */
const SET_NAME = /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)*$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `over` laid on `base`: objects merge key by key, anything else replaces. */
function merge(base: unknown, over: unknown): unknown {
  if (!isRecord(base) || !isRecord(over)) return over;
  return {
    ...base,
    ...Object.fromEntries(
      Object.entries(over).map((
        [key, value],
      ) => [key, key in base ? merge(base[key], value) : value]),
    ),
  };
}

/** A value as JSON when it reads as JSON (a number, a list, true), and as plain text otherwise. */
function valueOf(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** A run's name: lowercase letters, digits and hyphens, so it cannot leave its folder. */
export const RUN_NAME = /^[a-z0-9][a-z0-9-]{0,40}$/;

/** A config file's path: one JSON file directly in `configs/`, the only folder a run may read. */
const CONFIG_FILE = /^configs\/[A-Za-z0-9][A-Za-z0-9_.-]*\.json$/;

/**
 * Read `deno task run`'s command line: `--preset=`, `--config=`, `--name=`, and `--set
 * name=value` or `--set=name=value` any number of times. Anything else is a problem.
 */
export function readArgs(args: string[]): ArgsResult {
  const valueOf = (option: string): string | undefined =>
    args.find((arg) => arg.startsWith(`--${option}=`))?.slice(option.length + 3);
  const preset = valueOf("preset") ?? DEFAULT_PRESET;
  const file = valueOf("config");
  const name = valueOf("name") ?? preset;
  const sets = args.flatMap((arg, i) =>
    arg === "--set" ? [args[i + 1] ?? ""] : arg.startsWith("--set=") ? [arg.slice(6)] : []
  );
  const known = (arg: string, i: number): boolean =>
    /^--(preset|config|name|set)=/.test(arg) || arg === "--set" || args[i - 1] === "--set";
  const problems = [
    ...args.filter((arg, i) => !known(arg, i)).map((arg) => `${arg}: not an option of this task`),
    ...(isPreset(preset) ? [] : [`--preset=${preset}: one of ${PRESET_NAMES.join(", ")}`]),
    ...(file === undefined || (CONFIG_FILE.test(file) && !file.includes(".."))
      ? []
      : [`--config=${file}: a JSON file in configs/, such as configs/example.json`]),
    ...(RUN_NAME.test(name)
      ? []
      : [`--name=${name}: lowercase letters, digits and hyphens, at most 41`]),
  ];
  return problems.length === 0 && isPreset(preset)
    ? { ok: true as const, args: { preset, file, name, sets } }
    : { ok: false as const, problems };
}

/** Read one `--set name=value`. */
export function parseSet(text: string): SetResult {
  const at = text.indexOf("=");
  const name = text.slice(0, Math.max(0, at));
  return at > 0 && SET_NAME.test(name)
    ? { ok: true as const, path: name.split("."), value: valueOf(text.slice(at + 1)) }
    : { ok: false as const, problem: `--set ${text}: expected name=value` };
}

/**
 * The configuration a run asked for: the defaults, the preset, the config file's variables if
 * there is a file, and the `--set` overrides in the order given, checked by the schema.
 */
export function layer(preset: PresetName, file: unknown, sets: string[]): ParsedConfig {
  if (file !== undefined && !isRecord(file)) {
    return { ok: false as const, problems: ["the config file: one JSON object of run variables"] };
  }
  const read = sets.map(parseSet);
  const problems = read.flatMap((set) => set.ok ? [] : [set.problem]);
  if (problems.length > 0) return { ok: false as const, problems };
  const overrides = read.flatMap((set) =>
    set.ok ? [set.path.reduceRight((inner: unknown, key) => ({ [key]: inner }), set.value)] : []
  );
  return parseConfig([PRESETS[preset], file ?? {}, ...overrides].reduce(merge, defaultConfig()));
}

/** The variables of a configuration that are not at their defaults. */
export function differences(config: RunConfig): Difference[] {
  const defaults = defaultConfig();
  return (Object.keys(defaults) as RunVariable[]).flatMap((name) => {
    const [value, byDefault] = [JSON.stringify(config[name]), JSON.stringify(defaults[name])];
    return value === byDefault ? [] : [{ name, value, byDefault }];
  });
}

/**
 * A configuration as the engine takes it: the corpus, the fleet and the crawl, with durations
 * in virtual microseconds and one seed for corpus and fleet. `name` is what the crawl's tables
 * call the run.
 */
export function resolve(config: RunConfig, name: string): CrawlSetup {
  const kind = (kind: AssetKind): KindSpec => ({
    ...DEFAULT_CORPUS.kinds[kind],
    ...config.fileSizeDistribution[kind],
  });
  return {
    name,
    corpus: {
      ...DEFAULT_CORPUS,
      seed: config.seed,
      assetCount: config.assetCount,
      fileSizeMin: config.fileSizeMin,
      fileSizeMax: config.fileSizeMax,
      corpusSizeMax: config.corpusSizeMax,
      kinds: {
        page: kind("page"),
        image: kind("image"),
        document: kind("document"),
        audio: kind("audio"),
        video: kind("video"),
      },
      duplicateContentShare: config.duplicateContentShare,
      externalLinkShare: config.externalLinkShare,
      outOfScopeShare: config.outOfScopeShare,
      brokenResponseShare: config.brokenResponseShare,
      noisyUrlShare: config.noisyUrlShare,
      orphanShare: config.orphanShare,
      typeMismatchShare: config.typeMismatchShare,
      pageFanout: config.pageFanout,
      crossLinksPerPage: config.crossLinksPerPage,
    },
    fleet: {
      ...DEFAULT_FLEET,
      nodeCount: config.nodeCount,
      offlineFraction: config.offlineFraction,
      offlineDuration: config.offlineDuration * SECOND,
      offlineDistribution: config.offlineDistribution,
      offlineSpread: config.offlineSpread,
      returnEmptyShare: config.returnEmptyShare,
      fleetStorage: config.fleetStorage,
      nodeStorageSpread: config.nodeStorageSpread,
      seed: config.seed,
    },
    crawl: {
      ...DEFAULT_CRAWL,
      shards: config.frontierShards,
      batchSize: config.crawlBatchSize,
      batchLease: config.batchLease * SECOND,
      shardLease: config.shardLease * SECOND,
      groupSize: config.coordinationGroupSize,
      snapshotEvery: config.snapshotInterval * SECOND,
      sampleShare: config.sliceShare,
      rules: {
        ...DEFAULT_RULES,
        depthLimit: config.crawlDepthLimit,
        disallow: config.crawlDisallow,
      },
    },
    threads: config.loopThreads,
    fetchThreads: config.fetchThreads,
  };
}
