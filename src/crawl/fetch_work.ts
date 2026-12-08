/**
 * The pure part of a crawl: fetching URLs (ADR-0008). A fetch answers the URL, judges the answer,
 * and judges each link it carries; the result depends only on the URL's key, its link depth and
 * the rules, so any thread can do it, in any order.
 *
 * Two ways to the same result:
 *
 * - `text`, the reference: write the URL out, ask website.com (`respond`), and run the crawler's
 *   rules on every href (`judgeLink`), as the spike of ADR-0005 did.
 * - `ids`: draw the page's links as numbers (`drawLinks`) and map each straight to what the rules
 *   do with a link of its shape. `idRulesFor` works that out once, by running the rules on one
 *   href of every shape, and refuses rules it cannot stand for.
 *
 * In `ids` mode a share of URLs, picked by hash of the key, is fetched both ways, and the two
 * must agree exactly: outcome, size, every skip count, and every followed key in order.
 */
import { contentIdOf, kindOf, ORIGIN, sizeOf } from "../corpus/assets.ts";
import { KINDS } from "../corpus/config.ts";
import { mix32 } from "../corpus/hash.ts";
import { isPage } from "../corpus/layout.ts";
import {
  CLASS_CODE,
  createDraws,
  drawLinks,
  DYNAMIC_FORMS,
  hrefOf,
  SCHEME_FORMS,
  VARIANT_FORMS,
  variantHref,
} from "../corpus/links.ts";
import { respond } from "../corpus/server.ts";
import type { Corpus } from "../corpus/types/assets.ts";
import { judgeLink, judgeResponse } from "./canonical.ts";
import {
  ASSET_CODE,
  codeFor,
  codeOf,
  keyFrom,
  keyOfUrl,
  numberOf,
  pathOfKey,
  PATTERN,
  SUBS,
} from "./keys.ts";
import type { CrawlRules, FetchOutcome, SkipReason, Verdict } from "./types/canonical.ts";
import type {
  BatchUrls,
  ContextExtras,
  FetchContext,
  FetchMode,
  FetchRequest,
  FetchResult,
  IdRules,
  Probe,
  ShapeName,
  UrlFetch,
} from "./types/fetch_work.ts";

const TWO_32 = 2 ** 32;

/** Each outcome's code in a result, and the outcomes by code. */
export const OUTCOME: Record<FetchOutcome, number> = {
  stored: 0,
  redirect: 1,
  notFound: 2,
  serverError: 3,
  emptyPage: 4,
};
export const OUTCOMES = (Object.keys(OUTCOME) as FetchOutcome[])
  .toSorted((a, b) => OUTCOME[a] - OUTCOME[b]);

/** Set on a URL's outcome when the response carried an asset; the low bits are the outcome. */
export const ASSET_FLAG = 0x80;
export const OUTCOME_MASK = 0x7f;

/** Each skip reason's code in a result, and the reasons by code. */
export const SKIP: Record<SkipReason, number> = {
  notWeb: 0,
  samePage: 1,
  offDomain: 2,
  query: 3,
  disallowed: 4,
  tooDeep: 5,
};
export const SKIP_REASONS = (Object.keys(SKIP) as SkipReason[])
  .toSorted((a, b) => SKIP[a] - SKIP[b]);
const REASONS = SKIP_REASONS.length;

/** The key the text path gives a URL of no known shape when it has no table to keep its text. */
export const UNKNOWN_KEY = keyFrom(TWO_32 - 1, 0x7f);

/** Salt for the hash that picks the URLs fetched both ways. */
const SAMPLE_SALT = 0x7f4a7c15;

/** In the id rules: follow the link. A skip is its reason's code. */
const FOLLOW = -1;

/** Calendar years in a key run from this far below zero (src/crawl/keys.ts). */
const YEAR_BASE = 100_000;

/**
 * Asset types a link's verdict could depend on: the seed, a page, and each resource kind, since
 * each has its own path.
 */
const TYPES = 1 + KINDS.length;

/** How many forms each link shape has; a shape's verdicts sit side by side in the id rules. */
const SHAPE_FORMS: Record<ShapeName, number> = {
  asset: TYPES,
  variant: VARIANT_FORMS * TYPES,
  absoluteAsset: TYPES,
  external: 2,
  scheme: SCHEME_FORMS,
  dynamic: DYNAMIC_FORMS,
  trap: 1,
  notFound: 1,
  softNotFound: 1,
  serverError: 1,
  redirect: 1,
  redirectChain: 1,
  redirectLoop: 1,
  redirectOffDomain: 1,
  chainNext: 1,
  loopNext: 1,
  moved: 1,
};

const SHAPE_NAMES = Object.keys(SHAPE_FORMS) as ShapeName[];

/** Where each shape's verdicts start in the id rules. */
const SHAPE = Object.fromEntries(
  SHAPE_NAMES.map((name, i) => [
    name,
    SHAPE_NAMES.slice(0, i).reduce((sum, earlier) => sum + SHAPE_FORMS[earlier], 0),
  ]),
) as Record<ShapeName, number>;

const SHAPE_COUNT = SHAPE_NAMES.reduce((sum, name) => sum + SHAPE_FORMS[name], 0);

/** Followed links a result has room for at first, per URL; a page follows about 29. */
const LINK_ROOM = 8;

/** An empty result for `urls` URLs in `batches` batches. */
function createResult(urls: number, batches: number): FetchResult {
  const room = Math.max(64, LINK_ROOM * urls);
  return {
    outcomes: new Uint32Array(OUTCOMES.length * batches),
    skips: new Uint32Array(REASONS * batches),
    storedOther: new Uint32Array(batches),
    linksFound: new Uint32Array(batches),
    deepestAsset: new Uint8Array(batches),
    bytes: new Float64Array(batches),
    linkEnd: new Uint32Array(urls),
    seenEnd: new Uint32Array(urls),
    linkNumber: new Uint32Array(room),
    linkCode: new Uint8Array(room),
    links: 0,
    seenShard: new Uint16Array(room),
    seenLinks: 0,
    sampled: 0,
    mismatches: 0,
  };
}

/** An empty record for one URL's fetch. */
function createUrlFetch(): UrlFetch {
  return {
    outcome: 0,
    size: 0,
    found: 0,
    skips: new Uint32Array(REASONS),
    linkNumber: new Uint32Array(128),
    linkCode: new Uint8Array(128),
    links: 0,
  };
}

/** Add a followed link to a URL's fetch, growing its link arrays when they are full. */
function pushLink(into: UrlFetch, number: number, code: number): void {
  if (into.links === into.linkNumber.length) {
    const numbers = new Uint32Array(2 * into.links);
    const codes = new Uint8Array(2 * into.links);
    numbers.set(into.linkNumber);
    codes.set(into.linkCode);
    into.linkNumber = numbers;
    into.linkCode = codes;
  }
  into.linkNumber[into.links] = number;
  into.linkCode[into.links++] = code;
}

/** Make room in a result's two link streams for `more` links, whichever stream they go to. */
function reserve(result: FetchResult, more: number): void {
  if (result.links + more > result.linkNumber.length) {
    const room = 2 * (result.links + more);
    const numbers = new Uint32Array(room);
    const codes = new Uint8Array(room);
    numbers.set(result.linkNumber);
    codes.set(result.linkCode);
    result.linkNumber = numbers;
    result.linkCode = codes;
  }
  if (result.seenLinks + more > result.seenShard.length) {
    const shards = new Uint16Array(2 * (result.seenLinks + more));
    shards.set(result.seenShard);
    result.seenShard = shards;
  }
}

/**
 * Add one URL's fetch to its batch's totals in a result, and its followed links to the result's
 * streams. With `seen` given, a link to an asset whose seen bit is set goes out as that asset's
 * shard alone. The frontier's thread may be setting bits meanwhile; it only ever adds bits, so a
 * bit read as set here was set, whatever mix of a word's old and new bytes the read saw.
 */
function append(
  ctx: FetchContext,
  result: FetchResult,
  batch: number,
  url: number,
  code: number,
  depth: number,
  fetched: UrlFetch,
  seen: Uint32Array | undefined,
): void {
  const outcome = fetched.outcome & OUTCOME_MASK;
  result.outcomes[OUTCOMES.length * batch + outcome]++;
  if (outcome === OUTCOME.stored) {
    if ((fetched.outcome & ASSET_FLAG) === 0) {
      result.storedOther[batch]++;
    } else {
      if (depth > result.deepestAsset[batch]) result.deepestAsset[batch] = depth;
      if (code === ASSET_CODE) result.bytes[batch] += fetched.size;
    }
  }
  result.linksFound[batch] += fetched.found;
  // Loops: the path every fetch and every followed link takes on a worker thread.
  for (let reason = 0; reason < REASONS; reason++) {
    result.skips[REASONS * batch + reason] += fetched.skips[reason];
  }
  reserve(result, fetched.links);
  const { linkNumber, linkCode, seenShard } = result;
  const shards = ctx.shards;
  let links = result.links;
  let seenLinks = result.seenLinks;
  for (let l = 0; l < fetched.links; l++) {
    const n = fetched.linkNumber[l];
    const c = fetched.linkCode[l];
    if (seen !== undefined && c === ASSET_CODE && (seen[n >>> 5] & (1 << (n & 31))) !== 0) {
      seenShard[seenLinks++] = mix32(n) % shards;
    } else {
      linkNumber[links] = n;
      linkCode[links++] = c;
    }
  }
  result.links = links;
  result.seenLinks = seenLinks;
  result.linkEnd[url] = links;
  result.seenEnd[url] = seenLinks;
}

/** An asset's type, for the id rules: 0 the seed, 1 a page, then each resource kind. */
function typeOf(corpus: Corpus, id: number): number {
  if (id === 0) return 0;
  if (isPage(corpus.layout, id)) return 1;
  return 2 + corpus.resourceKinds.indexOf(kindOf(corpus, id));
}

/** One canonical path of each asset type; the id in it need not name a real asset. */
function typePaths(corpus: Corpus): string[] {
  return [
    "/",
    "/p/1z",
    ...corpus.resourceKinds.map((kind) => `/a/${kind}/1z.${corpus.config.kinds[kind].extension}`),
  ];
}

/** One href of every link shape and form, with the URL each must lead to if followed. */
function probes(corpus: Corpus): Probe[] {
  const n = 123_456;
  const at = (form: number, forms: number): number => (form + 0.5) / forms;
  const own = (shape: ShapeName, href: string): Probe => ({
    shape: SHAPE[shape],
    href,
    expect: ORIGIN + href,
  });
  const never = (shape: ShapeName, form: number, href: string): Probe => ({
    shape: SHAPE[shape] + form,
    href,
    expect: undefined,
  });
  return [
    ...typePaths(corpus).flatMap((path, type): Probe[] => [
      { shape: SHAPE.asset + type, href: path, expect: ORIGIN + path },
      { shape: SHAPE.absoluteAsset + type, href: ORIGIN + path, expect: ORIGIN + path },
      ...Array.from({ length: VARIANT_FORMS }, (_, form): Probe => ({
        shape: SHAPE.variant + form * TYPES + type,
        href: variantHref(path, n, at(form, VARIANT_FORMS)),
        expect: ORIGIN + path,
      })),
    ]),
    never("external", 0, hrefOf(corpus, "external", n, 0, 0.1)),
    never("external", 1, hrefOf(corpus, "external", n, 0, 0.9)),
    ...Array.from(
      { length: SCHEME_FORMS },
      (_, form) => never("scheme", form, hrefOf(corpus, "scheme", n, 0, at(form, SCHEME_FORMS))),
    ),
    ...Array.from(
      { length: DYNAMIC_FORMS },
      (_, form) => never("dynamic", form, hrefOf(corpus, "dynamic", n, 0, at(form, DYNAMIC_FORMS))),
    ),
    own("trap", hrefOf(corpus, "trap", n, 0, 0)),
    own("notFound", hrefOf(corpus, "notFound", n, 0, 0)),
    own("softNotFound", hrefOf(corpus, "softNotFound", n, 0, 0)),
    own("serverError", hrefOf(corpus, "serverError", n, 0, 0)),
    own("redirect", hrefOf(corpus, "redirect", n, 71, 0)),
    own("redirectChain", hrefOf(corpus, "redirectChain", n, 71, 0)),
    own("redirectLoop", hrefOf(corpus, "redirectLoop", n, 0, 0)),
    own("redirectOffDomain", hrefOf(corpus, "redirectOffDomain", n, 0, 0)),
    { shape: SHAPE.chainNext, href: `${ORIGIN}/rc/3/1z`, expect: `${ORIGIN}/rc/3/1z` },
    { shape: SHAPE.loopNext, href: `${ORIGIN}/rl/1z/1`, expect: `${ORIGIN}/rl/1z/1` },
    never("moved", 0, "https://ext-0.example/moved/1z"),
  ];
}

/**
 * The fixed start of each path that goes on with a number. A rule that tells such paths apart by
 * their number is beyond the id path, which judges a shape as a whole.
 */
function numberedPrefixes(corpus: Corpus): string[] {
  return [
    "/p/",
    ...corpus.resourceKinds.map((kind) => `/a/${kind}/`),
    ...["missing", "gone", "error", "r", "rc", "rl", "ro", "calendar", "account"].map((name) =>
      `/${name}/`
    ),
    "/api/v1/items/",
  ];
}

/** A verdict as the id rules hold it, or undefined when the id path cannot stand for it. */
function verdictCode(verdict: Verdict, expect: string | undefined): number | undefined {
  if (!verdict.follow) return SKIP[verdict.reason];
  return verdict.url === expect ? FOLLOW : undefined;
}

/**
 * Work out what the rules do with each link shape, by judging one href of each from the seed
 * page and from an inner page. Throws for rules whose verdict on some shape the id path cannot
 * stand for: a followed link that leads somewhere other than the shape's own URL, a verdict
 * that depends on the page carrying the link, or an exclusion that reaches into a path's number.
 */
export function idRulesFor(corpus: Corpus, rules: CrawlRules): IdRules {
  const tooFine = rules.disallow.filter((excluded) =>
    numberedPrefixes(corpus).some((prefix) =>
      excluded.startsWith(prefix) && excluded.length > prefix.length
    )
  );
  if (tooFine.length > 0) {
    throw new Error(`the id path cannot stand for the exclusions: ${tooFine.join(", ")}`);
  }
  const bases = [`${ORIGIN}/`, `${ORIGIN}/p/1z`];
  const judged = probes(corpus).map((probe) => {
    const codes = bases.map((base) =>
      verdictCode(judgeLink(probe.href, base, 0, rules), probe.expect)
    );
    return { probe, code: codes[0] === codes[1] ? codes[0] : undefined };
  });
  const unsupported = judged.filter(({ code }) => code === undefined).map(({ probe }) =>
    probe.href
  );
  if (unsupported.length > 0) {
    throw new Error(`the id path cannot stand for these rules on: ${unsupported.join(", ")}`);
  }
  const verdict = new Int8Array(SHAPE_COUNT);
  judged.forEach(({ probe, code }) => (verdict[probe.shape] = code ?? FOLLOW));
  const allFollow = (shape: ShapeName): boolean =>
    verdict.subarray(SHAPE[shape], SHAPE[shape] + SHAPE_FORMS[shape]).every((v) => v === FOLLOW);
  return { verdict, assetsFollow: allFollow("asset"), variantsFollow: allFollow("variant") };
}

/**
 * What a fetch needs besides its URLs. With no key functions among the extras, a URL of no known
 * shape gets `UNKNOWN_KEY`.
 */
export function createContext(
  corpus: Corpus,
  rules: CrawlRules,
  mode: FetchMode,
  sampleShare: number,
  extras: ContextExtras = {},
): FetchContext {
  return {
    corpus,
    rules,
    mode,
    sampleCut: Math.floor(sampleShare * TWO_32),
    idRules: mode === "ids" ? idRulesFor(corpus, rules) : undefined,
    keyOf: extras.keyOf ?? ((url) => keyOfUrl(corpus, url) ?? UNKNOWN_KEY),
    urlOf: extras.urlOf ?? ((number, code) => ORIGIN + pathOfKey(corpus, number, code)),
    seen: extras.seen,
    shards: extras.shards ?? 1,
    draws: createDraws(),
    one: createUrlFetch(),
    other: createUrlFetch(),
    oneBatch: {
      count: 0,
      numbers: new Uint32Array(0),
      codes: new Uint8Array(0),
      depths: new Uint8Array(0),
      batchEnds: new Uint32Array(1),
    },
  };
}

/** Record a verdict on one of a URL's links: a followed link's key, or a skip. */
function noteVerdict(ctx: FetchContext, into: UrlFetch, verdict: Verdict): void {
  if (!verdict.follow) {
    into.skips[SKIP[verdict.reason]]++;
    return;
  }
  const key = ctx.keyOf(verdict.url);
  pushLink(into, numberOf(key), codeOf(key));
}

/** Clear a URL's record for the next fetch. */
function reset(into: UrlFetch): void {
  into.links = 0;
  into.skips.fill(0);
}

/** Fetch one URL by text into a URL's record. */
function fetchByText(
  ctx: FetchContext,
  into: UrlFetch,
  number: number,
  code: number,
  depth: number,
): void {
  const { corpus, rules } = ctx;
  reset(into);
  const url = ctx.urlOf(number, code);
  const response = respond(corpus, url);
  const judgment = judgeResponse(response, url, depth, rules);
  const carriesAsset = response.assetId !== undefined;
  into.outcome = OUTCOME[judgment.outcome] | (carriesAsset ? ASSET_FLAG : 0);
  into.size = judgment.outcome === "stored" && carriesAsset ? response.size ?? 0 : 0;
  into.found = judgment.outcome === "stored" ? response.links.length : 0;
  if (judgment.outcome === "stored") {
    response.links.forEach((link) =>
      noteVerdict(ctx, into, judgeLink(link.href, url, depth + 1, rules))
    );
  } else if (judgment.next !== undefined) {
    noteVerdict(ctx, into, judgment.next);
  }
}

/**
 * Judge one link of a shape and form: skip it for the rules' reason or for its depth, or follow
 * it under the given key.
 */
function judge(
  ctx: FetchContext,
  into: UrlFetch,
  tooDeep: boolean,
  shape: number,
  number: number,
  code: number,
): void {
  const verdict = ctx.idRules!.verdict[shape];
  if (verdict !== FOLLOW) into.skips[verdict]++;
  else if (tooDeep) into.skips[SKIP.tooDeep]++;
  else pushLink(into, number, code);
}

/** Judge a link to an asset, in a shape whose verdict may depend on the asset's type. */
function judgeAsset(
  ctx: FetchContext,
  into: UrlFetch,
  tooDeep: boolean,
  shape: number,
  allFollow: boolean,
  id: number,
): void {
  const form = allFollow ? shape : shape + typeOf(ctx.corpus, id);
  judge(ctx, into, tooDeep, form, id, ASSET_CODE);
}

/**
 * Fetch one URL by ids into a URL's record. A hot path (ADR-0008): 44 links a page, so it stays
 * loops and plain branches.
 */
function fetchByIds(
  ctx: FetchContext,
  into: UrlFetch,
  number: number,
  code: number,
  depth: number,
): void {
  const { corpus, rules } = ctx;
  const { layout } = corpus;
  const ids = ctx.idRules!;
  const tooDeep = depth + 1 > rules.depthLimit;
  reset(into);
  const pattern = Math.floor(code / SUBS);
  const sub = code % SUBS;
  let outcome = OUTCOME.notFound;
  let found = 0;
  let size = 0;

  if (pattern === PATTERN.asset) {
    outcome = OUTCOME.stored | ASSET_FLAG;
    size = sizeOf(corpus, contentIdOf(corpus, number), kindOf(corpus, number));
    if (isPage(layout, number)) {
      const draws = ctx.draws;
      found = drawLinks(corpus, number, draws);
      const { classCode, n, target, form } = draws;
      for (let i = 0; i < found; i++) {
        const t = target[i];
        switch (classCode[i]) {
          case CLASS_CODE.asset:
            judgeAsset(ctx, into, tooDeep, SHAPE.asset, ids.assetsFollow, t);
            break;
          case CLASS_CODE.variant: {
            const shape = SHAPE.variant + Math.floor(form[i] * VARIANT_FORMS) * TYPES;
            judgeAsset(ctx, into, tooDeep, shape, ids.variantsFollow, t);
            break;
          }
          case CLASS_CODE.external:
            judge(ctx, into, tooDeep, SHAPE.external + (form[i] < 0.75 ? 0 : 1), 0, 0);
            break;
          case CLASS_CODE.scheme:
            judge(
              ctx,
              into,
              tooDeep,
              SHAPE.scheme + Math.floor(form[i] * SCHEME_FORMS),
              0,
              0,
            );
            break;
          case CLASS_CODE.dynamic:
            judge(
              ctx,
              into,
              tooDeep,
              SHAPE.dynamic + Math.floor(form[i] * DYNAMIC_FORMS),
              0,
              0,
            );
            break;
          case CLASS_CODE.trap:
            judge(
              ctx,
              into,
              tooDeep,
              SHAPE.trap,
              (2000 + n[i] % 30 + YEAR_BASE) * 12 + n[i] % 12,
              codeFor("calendar"),
            );
            break;
          case CLASS_CODE.notFound:
            judge(ctx, into, tooDeep, SHAPE.notFound, n[i], codeFor("missing"));
            break;
          case CLASS_CODE.softNotFound:
            judge(ctx, into, tooDeep, SHAPE.softNotFound, n[i], codeFor("gone"));
            break;
          case CLASS_CODE.serverError:
            judge(ctx, into, tooDeep, SHAPE.serverError, n[i], codeFor("error"));
            break;
          case CLASS_CODE.redirect:
            judge(ctx, into, tooDeep, SHAPE.redirect, t, codeFor("redirect"));
            break;
          case CLASS_CODE.redirectChain:
            judge(
              ctx,
              into,
              tooDeep,
              SHAPE.redirectChain,
              t,
              codeFor("chain", 2 + n[i] % 4),
            );
            break;
          case CLASS_CODE.redirectLoop:
            judge(ctx, into, tooDeep, SHAPE.redirectLoop, n[i], codeFor("loop", 0));
            break;
          case CLASS_CODE.redirectOffDomain:
            judge(ctx, into, tooDeep, SHAPE.redirectOffDomain, n[i], codeFor("offDomain"));
            break;
        }
      }
    }
  } else if (pattern === PATTERN.gone) {
    outcome = OUTCOME.emptyPage;
  } else if (pattern === PATTERN.error) {
    outcome = OUTCOME.serverError;
  } else if (pattern === PATTERN.redirect) {
    if (number < layout.reachable) {
      outcome = OUTCOME.redirect;
      judgeAsset(ctx, into, tooDeep, SHAPE.absoluteAsset, ids.assetsFollow, number);
    }
  } else if (pattern === PATTERN.offDomain) {
    outcome = OUTCOME.redirect;
    judge(ctx, into, tooDeep, SHAPE.moved, 0, 0);
  } else if (pattern === PATTERN.chain) {
    if (number < layout.reachable && sub >= 1) {
      outcome = OUTCOME.redirect;
      if (sub > 1) {
        judge(ctx, into, tooDeep, SHAPE.chainNext, number, codeFor("chain", sub - 1));
      } else judgeAsset(ctx, into, tooDeep, SHAPE.absoluteAsset, ids.assetsFollow, number);
    }
  } else if (pattern === PATTERN.loop) {
    if (sub <= 2) {
      outcome = OUTCOME.redirect;
      judge(ctx, into, tooDeep, SHAPE.loopNext, number, codeFor("loop", (sub + 1) % 3));
    }
  } else if (pattern === PATTERN.calendar) {
    // A trap page: stored, with links to the next month, the month before and the next year. A
    // calendar key counts months, so December's next month is January of the next year.
    outcome = OUTCOME.stored;
    found = 3;
    const calendar = codeFor("calendar");
    judge(ctx, into, tooDeep, SHAPE.trap, number + 1, calendar);
    judge(ctx, into, tooDeep, SHAPE.trap, number - 1, calendar);
    judge(ctx, into, tooDeep, SHAPE.trap, number + 12, calendar);
  } else if (pattern !== PATTERN.missing) {
    throw new Error(`the id path cannot fetch a URL kept as text (code ${code})`);
  }

  into.outcome = outcome;
  into.size = size;
  into.found = found;
}

/** Whether a URL is one of those fetched both ways. */
function isSampled(ctx: FetchContext, number: number, code: number): boolean {
  return mix32(number ^ Math.imul(code + 1, SAMPLE_SALT)) < ctx.sampleCut;
}

/**
 * Fetch again by text the URL whose fetch by ids sits in `ctx.one`, and say whether the two
 * fetches agree exactly.
 */
function agrees(ctx: FetchContext, number: number, code: number, depth: number): boolean {
  const ids = ctx.one;
  const text = ctx.other;
  fetchByText(ctx, text, number, code, depth);
  return text.outcome === ids.outcome && text.size === ids.size && text.found === ids.found &&
    text.links === ids.links &&
    text.skips.every((count, reason) => count === ids.skips[reason]) &&
    text.linkNumber.subarray(0, text.links).every((n, l) =>
      n === ids.linkNumber[l] && text.linkCode[l] === ids.linkCode[l]
    );
}

/**
 * Fetch every URL of a request. With `markSeen` and a context that holds the frontier's seen
 * bits, links to assets already seen go out as their shard alone.
 */
export function fetchGroup(ctx: FetchContext, request: FetchRequest, markSeen = true): FetchResult {
  const result = createResult(request.count, request.batchEnds.length);
  fetchInto(ctx, request, result, markSeen ? ctx.seen : undefined);
  // Give back the streams' unused room: results wait in memory until their batches end.
  result.linkNumber = result.linkNumber.slice(0, result.links);
  result.linkCode = result.linkCode.slice(0, result.links);
  result.seenShard = result.seenShard.slice(0, result.seenLinks);
  return result;
}

/** A result to fetch one batch after another into, for a caller that uses each result at once. */
export function createBatchResult(batchSize: number): FetchResult {
  return createResult(batchSize, 1);
}

/**
 * Fetch one batch into a result made by `createBatchResult`, which the next call overwrites: no
 * memory changes hands, so a loop that fetches a batch and uses its result at once pays for no
 * allocation (ADR-0008).
 */
export function fetchBatch(ctx: FetchContext, urls: BatchUrls, into: FetchResult): FetchResult {
  into.outcomes.fill(0);
  into.skips.fill(0);
  into.storedOther[0] = 0;
  into.linksFound[0] = 0;
  into.deepestAsset[0] = 0;
  into.bytes[0] = 0;
  into.links = 0;
  into.seenLinks = 0;
  into.sampled = 0;
  into.mismatches = 0;
  ctx.oneBatch.count = urls.count;
  ctx.oneBatch.numbers = urls.numbers;
  ctx.oneBatch.codes = urls.codes;
  ctx.oneBatch.depths = urls.depths;
  ctx.oneBatch.batchEnds[0] = urls.count;
  fetchInto(ctx, ctx.oneBatch, into, ctx.seen);
  return into;
}

/** Fetch every URL of a request into an empty result. */
function fetchInto(
  ctx: FetchContext,
  request: FetchRequest,
  result: FetchResult,
  seen: Uint32Array | undefined,
): void {
  const fetchOne = ctx.mode === "text" ? fetchByText : fetchByIds;
  const check = ctx.mode === "ids" && ctx.sampleCut > 0;
  const one = ctx.one;
  // A loop: each URL's links go after the last URL's in the result, and batches come in order.
  let batch = 0;
  for (let u = 0; u < request.count; u++) {
    while (u === request.batchEnds[batch]) batch++;
    const number = request.numbers[u];
    const code = request.codes[u];
    const depth = request.depths[u];
    fetchOne(ctx, one, number, code, depth);
    if (check && isSampled(ctx, number, code)) {
      result.sampled++;
      if (!agrees(ctx, number, code, depth)) result.mismatches++;
    }
    append(ctx, result, batch, u, code, depth, one, seen);
  }
}

/** One batch's URLs as a request. */
export function requestFor(urls: BatchUrls): FetchRequest {
  return {
    count: urls.count,
    numbers: urls.numbers,
    codes: urls.codes,
    depths: urls.depths,
    batchEnds: Uint32Array.of(urls.count),
  };
}
