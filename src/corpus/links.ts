/**
 * A page's out-links (ADR-0003), computed from its id: its child pages and its own resources (the
 * backbone, which makes every non-orphan asset reachable), cross-links drawn log-uniformly over the
 * site, and mess links in the shares the run variables set, each labeled with its ground truth.
 * `drawLinks` gives the links as numbers; `linksOf` renders each one's href from those numbers.
 */
import { canonicalPath } from "./assets.ts";
import { hashPrefix, hashSlot, logUniform, SALT } from "./hash.ts";
import { childrenOf, resourcesOf } from "./layout.ts";
import type { Corpus } from "./types/assets.ts";
import type { Link, LinkDraws, MessCuts, MessGroup, UrlClass } from "./types/links.ts";

const TWO_32 = 2 ** 32;

/** How each mess group splits into classes, by weight; ADR-0003 fixes these. */
export const MESS_CLASSES: Record<MessGroup, ReadonlyArray<readonly [UrlClass, number]>> = {
  external: [["external", 0.8], ["scheme", 0.2]],
  outOfScope: [["dynamic", 0.8], ["trap", 0.2]],
  broken: [
    ["notFound", 0.35],
    ["softNotFound", 0.15],
    ["serverError", 0.1],
    ["redirect", 0.2],
    ["redirectChain", 0.1],
    ["redirectLoop", 0.05],
    ["redirectOffDomain", 0.05],
  ],
  noisy: [["variant", 1]],
};

const GROUPS: MessGroup[] = ["external", "outOfScope", "broken", "noisy"];

/** Each class's code in a `LinkDraws`. */
export const CLASS_CODE: Record<UrlClass, number> = {
  asset: 0,
  variant: 1,
  external: 2,
  scheme: 3,
  dynamic: 4,
  trap: 5,
  notFound: 6,
  softNotFound: 7,
  serverError: 8,
  redirect: 9,
  redirectChain: 10,
  redirectLoop: 11,
  redirectOffDomain: 12,
};

/** The class of each code: the keys of `CLASS_CODE`, which are exactly the classes. */
export const URL_CLASSES = (Object.keys(CLASS_CODE) as UrlClass[])
  .toSorted((a, b) => CLASS_CODE[a] - CLASS_CODE[b]);

/** The forms a noisy link can take, and the kinds of scheme and dynamic link. */
export const VARIANT_FORMS = 6;
export const DYNAMIC_FORMS = 5;

/** Each group's share of a page's out-links. */
export function groupShares(corpus: Corpus): Record<MessGroup, number> {
  const c = corpus.config;
  return {
    external: c.externalLinkShare,
    outOfScope: c.outOfScopeShare,
    broken: c.brokenResponseShare,
    noisy: c.noisyUrlShare,
  };
}

/** The running shares of weighted options: option `i` is the pick when u falls below `cuts[i]` first. */
function cutsOf(weights: number[]): number[] {
  const total = weights.reduce((sum, w) => sum + w, 0);
  // A loop: each cut adds to the one before, in the order a pick walks them.
  const cuts: number[] = [];
  let running = 0;
  for (const weight of weights) cuts.push(running += weight / total);
  return cuts;
}

/** The index of the option a uniform u picks; past the last cut, the last option. */
function pickIndex(cuts: number[], u: number): number {
  // A loop: `drawLinks` runs it twice for every mess link.
  for (let i = 0; i < cuts.length - 1; i++) {
    if (u < cuts[i]) return i;
  }
  return cuts.length - 1;
}

/** A corpus's mess shares as cuts: the groups', and each group's classes with their codes. */
function messCuts(corpus: Corpus): MessCuts {
  const shares = groupShares(corpus);
  return {
    share: GROUPS.reduce((sum, g) => sum + shares[g], 0),
    groups: cutsOf(GROUPS.map((g) => shares[g])),
    classes: GROUPS.map((g) => cutsOf(MESS_CLASSES[g].map(([, weight]) => weight))),
    codes: GROUPS.map((g) => MESS_CLASSES[g].map(([urlClass]) => CLASS_CODE[urlClass])),
  };
}

/** Each corpus's cuts, worked out once. */
const CUTS = new WeakMap<Corpus, MessCuts>();

function cutsFor(corpus: Corpus): MessCuts {
  const known = CUTS.get(corpus);
  if (known !== undefined) return known;
  const cuts = messCuts(corpus);
  CUTS.set(corpus, cuts);
  return cuts;
}

/** Empty draws, to pass to `drawLinks`. */
export function createDraws(capacity = 128): LinkDraws {
  return {
    count: 0,
    classCode: new Uint8Array(capacity),
    n: new Uint32Array(capacity),
    target: new Uint32Array(capacity),
    form: new Float64Array(capacity),
  };
}

/** Make room for `count` links. */
function reserve(draws: LinkDraws, count: number): void {
  if (count <= draws.classCode.length) return;
  Object.assign(draws, createDraws(2 * count));
}

/**
 * Draw every out-link of a page into `draws`, clean links first, then mess: each link's class and
 * numbers, with no href. Returns how many it drew.
 */
export function drawLinks(corpus: Corpus, page: number, draws: LinkDraws): number {
  const { config, layout } = corpus;
  const seed = config.seed;
  const cuts = cutsFor(corpus);
  const children = childrenOf(layout, page);
  const own = resourcesOf(layout, page);
  const clean = (children.end - children.first) + (own.end - own.first) + config.crossLinksPerPage;
  const messCount = Math.floor(
    clean * cuts.share / (1 - cuts.share) +
      hashSlot(hashPrefix(seed, page, SALT.messCount), 0) / TWO_32,
  );
  reserve(draws, clean + messCount);
  const { classCode, n, target, form } = draws;

  // A measured hot loop (ADR-0008): every fetch of a page runs it, 44 links a page.
  let i = 0;
  for (let id = children.first; id < children.end; id++) target[i++] = id;
  for (let id = own.first; id < own.end; id++) target[i++] = id;
  const cross = hashPrefix(seed, page, SALT.crossLink);
  for (let j = 0; j < config.crossLinksPerPage; j++) {
    target[i++] = logUniform(hashSlot(cross, j) / TWO_32, 0, layout.reachable);
  }
  classCode.fill(CLASS_CODE.asset, 0, clean);
  n.fill(0, 0, clean);
  form.fill(0, 0, clean);

  const group = hashPrefix(seed, page, SALT.messGroup);
  const urlClass = hashPrefix(seed, page, SALT.messClass);
  const messTarget = hashPrefix(seed, page, SALT.messTarget);
  const messForm = hashPrefix(seed, page, SALT.messForm);
  for (let j = 0; j < messCount; j++, i++) {
    const g = pickIndex(cuts.groups, hashSlot(group, j) / TWO_32);
    classCode[i] = cuts.codes[g][pickIndex(cuts.classes[g], hashSlot(urlClass, j) / TWO_32)];
    n[i] = hashSlot(messTarget, j);
    target[i] = logUniform(n[i] / TWO_32, 0, layout.reachable);
    form[i] = hashSlot(messForm, j) / TWO_32;
  }
  draws.count = i;
  return i;
}

/** A noisy href for an asset's canonical path, by a form drawn from u; the seed's path is `/`. */
export function variantHref(path: string, n: number, u: number): string {
  const isPagePath = path.startsWith("/p/");
  const forms: string[] = [
    `${path}?utm_source=newsletter&utm_medium=email`,
    `${path}?sessionid=${n.toString(36)}`,
    path === "/" ? `${path}?utm_campaign=home` : path.toUpperCase(),
    isPagePath ? `${path}/` : `${path}?ref=${n.toString(36)}&utm_source=feed`,
    `..${path}`,
    `//website.com${path}`,
  ];
  return forms[Math.floor(u * VARIANT_FORMS)];
}

const SCHEMES = [
  "mailto:contact@example.com",
  "tel:+15550100",
  "javascript:void(0)",
  "data:text/plain,hi",
  "#top",
];

/** How many kinds of scheme link there are. */
export const SCHEME_FORMS = SCHEMES.length;

/** The href of one link of a class, from the link's numbers. */
export function hrefOf(
  corpus: Corpus,
  urlClass: UrlClass,
  n: number,
  target: number,
  u: number,
): string {
  const n36 = n.toString(36);
  const t36 = target.toString(36);
  switch (urlClass) {
    case "external":
      return u < 0.75 ? `https://ext-${n % 997}.example/${n36}` : `https://cdn.website.com/${n36}`;
    case "scheme":
      return SCHEMES[Math.floor(u * SCHEMES.length)];
    case "dynamic":
      return [
        `/search?q=${n36}`,
        "/login",
        `/account/${n36}`,
        `/api/v1/items/${n36}`,
        `/form?id=${n36}`,
      ][
        Math.floor(u * DYNAMIC_FORMS)
      ];
    case "trap":
      return `/calendar/${2000 + (n % 30)}-${1 + (n % 12)}`;
    case "notFound":
      return `/missing/${n36}`;
    case "softNotFound":
      return `/gone/${n36}`;
    case "serverError":
      return `/error/${n36}`;
    case "redirect":
      return `/r/${t36}`;
    case "redirectChain":
      return `/rc/${2 + (n % 4)}/${t36}`;
    case "redirectLoop":
      return `/rl/${n36}/0`;
    case "redirectOffDomain":
      return `/ro/${n36}`;
    case "variant":
      return variantHref(canonicalPath(corpus, target), n, u);
    case "asset":
      // A clean link, written root-relative as a site's own links usually are.
      return canonicalPath(corpus, target);
  }
}

/** Classes whose link stands for an asset, and so carries its target. */
const TARGETED: ReadonlySet<UrlClass> = new Set<UrlClass>([
  "asset",
  "variant",
  "redirect",
  "redirectChain",
]);

/** Every out-link of a page, clean links first, then mess, each with its href. */
export function linksOf(corpus: Corpus, page: number): Link[] {
  const draws = createDraws();
  const count = drawLinks(corpus, page, draws);
  return Array.from({ length: count }, (_, i): Link => {
    const urlClass = URL_CLASSES[draws.classCode[i]];
    const target = draws.target[i];
    const href = hrefOf(corpus, urlClass, draws.n[i], target, draws.form[i]);
    return TARGETED.has(urlClass) ? { href, urlClass, target } : { href, urlClass };
  });
}
