/**
 * website.com's server (ADR-0003): `respond(url)` answers any URL the generator emits, as a table of
 * routes over the lowercased path. Assets answer with their size, content and links, the same
 * content at every noisy form of their URL; the mess answers as its class says; a trap page links
 * to more trap pages without end, three at a time.
 */
import { assetAt, canonicalUrl, ORIGIN } from "./assets.ts";
import { isPage } from "./layout.ts";
import { linksOf } from "./links.ts";
import type { Corpus } from "./types/assets.ts";
import type { Link, UrlClass } from "./types/links.ts";
import type { CorpusResponse, Route } from "./types/server.ts";

const HTML = "text/html";

/** A base-36 id from a path segment, or undefined when it is not one. */
function parseId(text: string): number | undefined {
  const id = parseInt(text, 36);
  return /^[0-9a-z]+$/.test(text) && Number.isSafeInteger(id) ? id : undefined;
}

const answer = (
  status: number,
  urlClass: UrlClass,
  extra: Partial<CorpusResponse> = {},
): CorpusResponse => ({ status, urlClass, links: [], ...extra });

const notFound = (): CorpusResponse => answer(404, "notFound");

/** An asset's answer: `asset` at its canonical URL, `variant` at any other form of it. */
function serveAsset(corpus: Corpus, id: number, url: URL): CorpusResponse {
  const asset = assetAt(corpus, id);
  return answer(200, url.href === canonicalUrl(corpus, id) ? "asset" : "variant", {
    contentType: asset.contentType,
    assetId: id,
    contentId: asset.contentId,
    size: asset.size,
    links: isPage(corpus.layout, id) ? linksOf(corpus, id) : [],
  });
}

/** A redirect to `location`, with its class. */
const redirect = (urlClass: UrlClass, location: string): CorpusResponse =>
  answer(301, urlClass, { location });

/** A trap page's links: the next month, the month before and the next year, without end. */
function trapLinks(year: number, month: number): Link[] {
  const next = month === 12 ? [year + 1, 1] : [year, month + 1];
  const previous = month === 1 ? [year - 1, 12] : [year, month - 1];
  return [next, previous, [year + 1, month]].map(([y, m]) => ({
    href: `/calendar/${y}-${m}`,
    urlClass: "trap",
  }));
}

/** website.com's routes, tried in order; the first match answers. */
export const ROUTES: Route[] = [
  { pattern: /^\/$/, answer: (corpus, _m, url) => serveAsset(corpus, 0, url) },
  {
    pattern: /^\/p\/([0-9a-z]+)\/?$/,
    answer: (corpus, m, url) => {
      const id = parseId(m[1]);
      return id !== undefined && id > 0 && isPage(corpus.layout, id)
        ? serveAsset(corpus, id, url)
        : notFound();
    },
  },
  {
    pattern: /^\/a\/([a-z]+)\/([0-9a-z]+)\.([0-9a-z]+)$/,
    answer: (corpus, m, url) => {
      const id = parseId(m[2]);
      if (id === undefined || id < corpus.layout.pages || id >= corpus.layout.assetCount) {
        return notFound();
      }
      const kind = assetAt(corpus, id).kind;
      return m[1] === kind && m[3] === corpus.config.kinds[kind].extension
        ? serveAsset(corpus, id, url)
        : notFound();
    },
  },
  {
    pattern: /^\/(search|login|form|account\/.+|api\/.+)$/,
    answer: () => answer(200, "dynamic", { contentType: HTML }),
  },
  {
    pattern: /^\/calendar\/(-?\d+)-(\d+)$/,
    answer: (_c, m) => {
      const month = Number(m[2]);
      return month >= 1 && month <= 12
        ? answer(200, "trap", { contentType: HTML, links: trapLinks(Number(m[1]), month) })
        : notFound();
    },
  },
  { pattern: /^\/missing\/.+$/, answer: notFound },
  {
    pattern: /^\/gone\/.+$/,
    answer: () => answer(200, "softNotFound", { contentType: HTML }),
  },
  { pattern: /^\/error\/.+$/, answer: () => answer(503, "serverError") },
  {
    pattern: /^\/r\/([0-9a-z]+)$/,
    answer: (corpus, m) => {
      const t = parseId(m[1]);
      return t !== undefined && t < corpus.layout.reachable
        ? redirect("redirect", canonicalUrl(corpus, t))
        : notFound();
    },
  },
  {
    pattern: /^\/rc\/(\d+)\/([0-9a-z]+)$/,
    answer: (corpus, m) => {
      const hops = Number(m[1]);
      const t = parseId(m[2]);
      if (t === undefined || t >= corpus.layout.reachable || hops < 1) return notFound();
      return redirect(
        "redirectChain",
        hops > 1 ? `${ORIGIN}/rc/${hops - 1}/${m[2]}` : canonicalUrl(corpus, t),
      );
    },
  },
  {
    pattern: /^\/rl\/([0-9a-z]+)\/([0-2])$/,
    answer: (_c, m) => redirect("redirectLoop", `${ORIGIN}/rl/${m[1]}/${(Number(m[2]) + 1) % 3}`),
  },
  {
    pattern: /^\/ro\/([0-9a-z]+)$/,
    answer: (_c, m) => redirect("redirectOffDomain", `https://ext-0.example/moved/${m[1]}`),
  },
];

/** What website.com answers for an absolute URL. */
export function respond(corpus: Corpus, href: string): CorpusResponse {
  // A URL the parser rejects, or another scheme, is not a web page; another host is not ours.
  const url = URL.canParse(href) ? new URL(href) : undefined;
  if (url === undefined || (url.protocol !== "https:" && url.protocol !== "http:")) {
    return answer(0, "scheme");
  }
  if (url.hostname !== "website.com") return answer(0, "external");
  const path = url.pathname.toLowerCase();
  for (const route of ROUTES) {
    const match = path.match(route.pattern);
    if (match) return route.answer(corpus, match, url);
  }
  return notFound();
}
