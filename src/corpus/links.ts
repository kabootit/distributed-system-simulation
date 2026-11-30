/**
 * A page's out-links (ADR-0003), computed from its id: its child pages and its own resources (the
 * backbone, which makes every non-orphan asset reachable), cross-links drawn log-uniformly over the
 * site, and mess links in the shares the run variables set, each labeled with its ground truth.
 */
import { canonicalPath } from "./assets.ts";
import { hash32, logUniform, SALT, unit } from "./hash.ts";
import { childrenOf, resourcesOf } from "./layout.ts";
import type { Corpus } from "./types/assets.ts";
import type { Link, MessGroup, UrlClass } from "./types/links.ts";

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

/** Pick from weighted options with a uniform u. */
function pick<T>(options: ReadonlyArray<readonly [T, number]>, u: number): T {
  const total = options.reduce((sum, [, w]) => sum + w, 0);
  // A loop: it stops at the first option whose running total passes u.
  let running = 0;
  for (const [option, weight] of options) {
    running += weight / total;
    if (u < running) return option;
  }
  return options[options.length - 1][0];
}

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

/** A clean link to an asset, written root-relative as a site's own links usually are. */
const assetLink = (corpus: Corpus, id: number): Link => ({
  href: canonicalPath(corpus, id),
  urlClass: "asset",
  target: id,
});

/** A noisy href for an asset, by a form drawn from u. */
function variantHref(corpus: Corpus, target: number, n: number, u: number): string {
  const path = canonicalPath(corpus, target);
  const isPagePath = path.startsWith("/p/");
  const forms: string[] = [
    `${path}?utm_source=newsletter&utm_medium=email`,
    `${path}?sessionid=${n.toString(36)}`,
    target === 0 ? `${path}?utm_campaign=home` : path.toUpperCase(),
    isPagePath ? `${path}/` : `${path}?ref=${n.toString(36)}&utm_source=feed`,
    `..${path}`,
    `//website.com${path}`,
  ];
  return forms[Math.floor(u * forms.length)];
}

const SCHEMES = [
  "mailto:contact@example.com",
  "tel:+15550100",
  "javascript:void(0)",
  "data:text/plain,hi",
  "#top",
];

/** The href for one mess link of a class. */
function messHref(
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
        Math.floor(u * 5)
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
      return variantHref(corpus, target, n, u);
    case "asset":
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

/** Every out-link of a page, clean links first, then mess. */
export function linksOf(corpus: Corpus, page: number): Link[] {
  const { config, layout } = corpus;
  const seed = config.seed;
  const children = childrenOf(layout, page);
  const own = resourcesOf(layout, page);
  const clean: Link[] = [
    ...Array.from({ length: children.end - children.first }, (_, i) => children.first + i),
    ...Array.from({ length: own.end - own.first }, (_, i) => own.first + i),
    ...Array.from(
      { length: config.crossLinksPerPage },
      (_, j) => logUniform(unit(seed, page, SALT.crossLink, j), 0, layout.reachable),
    ),
  ].map((id) => assetLink(corpus, id));

  const shares = groupShares(corpus);
  const messShare = GROUPS.reduce((sum, g) => sum + shares[g], 0);
  const expected = clean.length * messShare / (1 - messShare);
  const count = Math.floor(expected + unit(seed, page, SALT.messCount));
  const weighted = GROUPS.map((g) => [g, shares[g]] as const);

  const mess = Array.from({ length: count }, (_, j): Link => {
    const group = pick(weighted, unit(seed, page, SALT.messGroup, j));
    const urlClass = pick(MESS_CLASSES[group], unit(seed, page, SALT.messClass, j));
    const n = hash32(seed, page, SALT.messTarget, j);
    const target = logUniform(unit(seed, page, SALT.messTarget, j), 0, layout.reachable);
    const href = messHref(corpus, urlClass, n, target, unit(seed, page, SALT.messForm, j));
    return TARGETED.has(urlClass) ? { href, urlClass, target } : { href, urlClass };
  });
  return [...clean, ...mess];
}
