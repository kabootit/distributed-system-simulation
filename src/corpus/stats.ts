/**
 * The corpus's statistics against their targets (ADR-0003), by uniform sampling over the full id
 * space: sizes and the total, the kind mix, duplicates, orphans and type mismatches from sampled
 * assets; out-degree and the mess shares from sampled pages; depth exactly from the layout.
 */
import { createStream } from "../sim/random.ts";
import { assetAt } from "./assets.ts";
import { KINDS } from "./config.ts";
import { depthOf } from "./layout.ts";
import { groupShares, linksOf, MESS_CLASSES } from "./links.ts";
import type { Corpus } from "./types/assets.ts";
import type { AssetKind } from "./types/config.ts";
import type { MessGroup, UrlClass } from "./types/links.ts";
import type { CorpusStats, ExactSizes, StatRow } from "./types/stats.ts";

/** How many standard errors of a sampled share count as agreement with its target. */
const STANDARD_ERRORS = 5;
/** Below this size a file counts as small: per-object overhead rivals its bytes. */
const SMALL_FILE = 1_000;

const percent = (x: number): string => `${(x * 100).toFixed(x < 0.01 ? 3 : 2)}%`;
const bytes = (x: number): string =>
  x >= 1e12 ? `${(x / 1e12).toFixed(1)} TB` : x >= 1e6 ? `${(x / 1e6).toFixed(1)} MB` : `${x} B`;

/**
 * A share row from `hits` of `n` samples: pass when the measured share lies within
 * `STANDARD_ERRORS` standard errors of the target, sqrt(p(1 - p) / n), so the tolerance scales
 * with both the share and the sample size.
 */
function shareRow(name: string, target: number, hits: number, n: number): StatRow {
  const measured = hits / Math.max(1, n);
  const tolerance = STANDARD_ERRORS * Math.sqrt(target * (1 - target) / Math.max(1, n));
  return {
    name,
    target: `${percent(target)} ± ${percent(tolerance)}`,
    measured: percent(measured),
    pass: Math.abs(measured - target) <= tolerance,
  };
}

/** The group a URL class belongs to; clean asset links belong to none. */
const groupOf = (urlClass: UrlClass): MessGroup | undefined =>
  (Object.keys(MESS_CLASSES) as MessGroup[]).find((g) =>
    MESS_CLASSES[g].some(([c]) => c === urlClass)
  );

/**
 * Sample `assets` ids and `pages` pages uniformly, with the corpus seed's `storage` stream, and
 * compare every statistic with its target.
 */
export function corpusStats(corpus: Corpus, assets: number, pages: number): CorpusStats {
  const { config, layout } = corpus;
  const stream = createStream(config.seed, "storage");
  const kindCount = new Map<AssetKind, number>(KINDS.map((k) => [k, 0]));
  let total = 0;
  let squares = 0;
  let min = Infinity;
  let max = 0;
  let resources = 0;
  let duplicates = 0;
  let orphans = 0;
  let mismatches = 0;
  let small = 0;

  const start = performance.now();
  // A loop: ten million samples accumulate into running sums, with no array of them kept.
  for (let i = 0; i < assets; i++) {
    const asset = assetAt(corpus, Math.floor(stream.next() * layout.assetCount));
    total += asset.size;
    squares += asset.size * asset.size;
    min = Math.min(min, asset.size);
    max = Math.max(max, asset.size);
    if (asset.orphan) orphans++;
    else kindCount.set(asset.kind, kindCount.get(asset.kind)! + 1);
    if (asset.kind !== "page") {
      resources++;
      if (asset.contentId !== asset.id) duplicates++;
    }
    if (asset.typeMismatch) mismatches++;
    if (asset.size < SMALL_FILE) small++;
  }
  const assetSeconds = (performance.now() - start) / 1000;

  const mean = total / assets;
  const stdError = Math.sqrt(Math.max(0, squares / assets - mean * mean) / assets);
  const totalEstimate = mean * layout.assetCount;
  const totalHigh = (mean + 2 * stdError) * layout.assetCount;

  const linkClassCount = new Map<MessGroup | "clean", number>();
  let links = 0;
  for (let i = 0; i < pages; i++) {
    const page = Math.floor(stream.next() * layout.pages);
    for (const link of linksOf(corpus, page)) {
      const key = groupOf(link.urlClass) ?? "clean";
      linkClassCount.set(key, (linkClassCount.get(key) ?? 0) + 1);
      links++;
    }
  }
  const seconds = (performance.now() - start) / 1000;

  const reachableSampled = assets - orphans;
  const shares = groupShares(corpus);
  const resourceShareTotal = KINDS.filter((k) => k !== "page")
    .reduce((sum, k) => sum + config.kinds[k].share, 0);

  const rows: StatRow[] = [
    {
      name: "Smallest file",
      target: `≥ ${bytes(config.fileSizeMin)}`,
      measured: bytes(min),
      pass: min >= config.fileSizeMin,
    },
    {
      name: "Largest file",
      target: `≤ ${bytes(config.fileSizeMax)}`,
      measured: bytes(max),
      pass: max <= config.fileSizeMax,
    },
    {
      name: "Total corpus size (estimate, + 2 standard errors)",
      target: `< ${bytes(config.corpusSizeMax)}`,
      measured: `${bytes(totalEstimate)} (≤ ${bytes(totalHigh)})`,
      pass: totalHigh < config.corpusSizeMax,
    },
    shareRow(
      "Pages, of reachable assets",
      config.kinds.page.share,
      kindCount.get("page") ?? 0,
      reachableSampled,
    ),
    ...KINDS.filter((k) => k !== "page").map((k) =>
      shareRow(
        `${k[0].toUpperCase()}${k.slice(1)}, of reachable non-page assets`,
        config.kinds[k].share / resourceShareTotal,
        kindCount.get(k) ?? 0,
        reachableSampled - (kindCount.get("page") ?? 0),
      )
    ),
    shareRow(
      "Duplicate content, of non-page assets",
      config.duplicateContentShare,
      duplicates,
      resources,
    ),
    shareRow("Orphans, of all assets", config.orphanShare, orphans, assets),
    shareRow("Type mismatches, of all assets", config.typeMismatchShare, mismatches, assets),
    ...(Object.keys(shares) as MessGroup[]).map((g) =>
      shareRow(`Out-links in group ${g}`, shares[g], linkClassCount.get(g) ?? 0, links)
    ),
    {
      name: "Files under 1 KB, of all assets (the small-object load)",
      target: "reported",
      measured: percent(small / assets),
      pass: true,
    },
    {
      name: "Mean out-links per page",
      target: "reported",
      measured: (links / pages).toFixed(1),
      pass: true,
    },
    {
      name: "Backbone depth (deepest page, exact)",
      target: "reported",
      measured: String(depthOf(layout, layout.pages - 1)),
      pass: true,
    },
  ];

  return {
    rows,
    sampledAssets: assets,
    sampledPages: pages,
    seconds,
    assetsPerSecond: assets / assetSeconds,
  };
}

/** Stream every id once for the exact total, smallest and largest size. Minutes at full scale. */
export function exactSizes(corpus: Corpus): ExactSizes {
  const start = performance.now();
  let total = 0;
  let min = Infinity;
  let max = 0;
  // A loop over every id: a billion of them, so nothing gets kept but the running figures.
  for (let id = 0; id < corpus.layout.assetCount; id++) {
    const size = assetAt(corpus, id).size;
    total += size;
    min = Math.min(min, size);
    max = Math.max(max, size);
  }
  return { total, min, max, seconds: (performance.now() - start) / 1000 };
}

/** The rows as a markdown table. */
export function statsTable(stats: CorpusStats): string {
  return [
    "| Statistic | Target | Measured | Meets target |",
    "| --- | --- | --- | --- |",
    ...stats.rows.map((r) =>
      `| ${r.name} | ${r.target} | ${r.measured} | ${r.pass ? "yes" : "no"} |`
    ),
  ].join("\n");
}
