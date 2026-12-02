// The pages an AI used for one answer, as the page lists them: each page once, with its title or else its address, and the
// numbers the answer text uses for it ("[3]"), so a reference in the text can link to it. And the websites the AIs used,
// counted from exactly these listed pages, so every number on the page can be counted again by hand.
//
// Numbers of sources: only what the core read from the answer (`Source.index`), never the place of a source in the list. Two
// different pages never show the same number: a number two pages carry is dropped from both, and "[n]" in the text then
// stays text. A wrong link is worse than none.
import { isOwn, type ownRules, siteOf, type Source } from "@seenstat/core";
import { readableHost, readableUrlText } from "./address";
import { sourceIndexOf } from "./core-extra";
import { isDirectoryOrPlatform } from "./directories";

/** Rules for the own website, as ownRules() of the core makes them. */
export type OwnRules = ReturnType<typeof ownRules>;

export interface SourceView {
  url: string;
  /** A page of the checked website (set by the result view; absent elsewhere). */
  own?: boolean;
  /** The host as people read it ("bodenacherküchen.ch", not "xn--bodenacherkchen-9vb.ch"). */
  domain: string;
  /** The registrable domain as the core counts it, lower case, punycode: "learn.g2.com" is "g2.com". */
  site: string;
  /** The page title, or the address when there is no title (or the title is just the domain). */
  label: string;
  /** True when `label` is a title: the page then shows the domain next to it. */
  titled: boolean;
  /** The numbers the answer text uses for this page, e.g. [3] for "[3]". */
  refs: number[];
}

const MAX_LABEL_CHARS = 120;

/**
 * Parts of an address that only track the visit and say nothing about the page: campaign tags (utm_*), click ids of
 * Microsoft (msockid, msclkid), Facebook (fbclid) and Google (gclid, dclid, srsltid).
 */
const TRACKING_PARAM = /^(?:utm_[a-z0-9_]*|msockid|msclkid|fbclid|gclid|gclsrc|dclid|srsltid)$/i;

/** The address without tracking parts; unchanged when it has none or cannot be read. */
export function withoutTracking(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const names = [...new Set([...u.searchParams.keys()].filter((name) => TRACKING_PARAM.test(name)))];
  if (names.length === 0) return url;
  for (const name of names) u.searchParams.delete(name);
  if ([...u.searchParams.keys()].length === 0) u.search = "";
  return u.toString();
}

/** Same page: host without www, path without a trailing slash, query without tracking parameters, no fragment. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    const params = [...u.searchParams.entries()].filter(([name]) => !TRACKING_PARAM.test(name));
    const query = params.length ? `?${new URLSearchParams(params).toString()}` : "";
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${query}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

/** A path longer than this is shortened to its first and last part. */
const MAX_PATH_CHARS = 40;
const MAX_SEGMENT_CHARS = 40;

function decodedSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** "/hc/en-us/articles/29035269414036-Changelog" gives "/hc/…/29035269414036-Changelog", cut to a readable length. */
function shortPath(path: string): string {
  const segments = path.split("/").filter((part) => part !== "").map(decodedSegment);
  if (segments.length === 0) return "";
  const cut = (part: string) => ([...part].length > MAX_SEGMENT_CHARS ? `${[...part].slice(0, MAX_SEGMENT_CHARS - 1).join("")}…` : part);
  // A long number before the words of the last part says nothing to people: "360035487372-frequently-asked-questions"
  const last = segments[segments.length - 1]!.replace(/^\d{6,}-(?=\p{L})/u, "");
  if (last !== "") segments[segments.length - 1] = last;
  const full = `/${segments.join("/")}`;
  if ([...full].length <= MAX_PATH_CHARS) return full;
  if (segments.length === 1) return `/${cut(segments[0]!)}`;
  return `/${cut(segments[0]!)}/…/${cut(segments[segments.length - 1]!)}`;
}

/**
 * The address as people read it: the host without www. (readable) and a short path, never the query or the fragment (they can
 * hold user names: "?username=…"). "https://www.jotform.com/pricing/?username=a" gives "jotform.com/pricing".
 */
export function readableAddress(url: string): string {
  try {
    const u = new URL(url);
    const host = readableHost(u.hostname.toLowerCase().replace(/^www\./, ""));
    return `${host}${shortPath(u.pathname)}`;
  } catch {
    const text = readableUrlText(url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[?#].*$/, "").replace(/\/+$/, ""));
    return text.length > MAX_LABEL_CHARS ? `${text.slice(0, MAX_LABEL_CHARS - 3)}...` : text;
  }
}

/**
 * A title that is no title: a query part ("?username=…", "page=4&per_page=100"), a file name ("articles.json") or a bare
 * address. The page then shows the short address instead.
 */
export function junkTitle(title: string): boolean {
  const t = title.trim();
  if (t === "") return true;
  if (/^[?&#=]/.test(t)) return true;
  if (!/\s/.test(t) && /=/.test(t)) return true;
  if (/^[\w.%~-]+\.(?:json|xml|php|aspx?|jsp|cgi|txt|csv|rss|atom|js)$/i.test(t)) return true;
  if (/^(?:https?:\/\/|www\.)\S+$/i.test(t)) return true;
  return false;
}

/** Paths that are a script, where the query may choose the page ("index.php?id=3"). */
const SCRIPT_PATH = /\.(?:php|aspx?|jsp|cgi|pl)$/i;

/**
 * One entry per page in the list under an answer and when pages are counted: like pageKey, but an address whose path names a
 * page (not the root, not a script) is one page whatever its query says: "jotform.com/pricing?username=a" and "?username=b" are
 * the same page. "site.com/?p=12" and "index.php?id=3" keep their query, it chooses the page there.
 */
export function listKey(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, "");
    if (path === "" || SCRIPT_PATH.test(path)) return pageKey(url);
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${path}`;
  } catch {
    return pageKey(url);
  }
}

/**
 * How the numbers of a stored answer's sources were kept. "index": only numbers the core read from the answer (results stored
 * from 2 December 2026, round 5, on). "legacy": older results, where the store filled every missing number with the place of
 * the source in the list (1 for the first), which can be wrong.
 */
export type SourceNumbering = "index" | "legacy";

export interface NumberingContext {
  numbering: SourceNumbering;
  /** Only Perplexity numbers its sources in the text; needed for "legacy". */
  engine?: string;
  /** The answer text, needed for "legacy". */
  text?: string | null;
}

const MARKER = /\[(\d{1,3})\]/g;

/** The numbers "[n]" in a text in the order of their first use. */
export function markerOrder(text: string): number[] {
  const order: number[] = [];
  for (const m of text.matchAll(MARKER)) {
    const n = Number(m[1]);
    if (!order.includes(n)) order.push(n);
  }
  return order;
}

/**
 * The number each source carries in the text, by its place in `sources` (undefined: none).
 * "index": the core's `index`, nothing else.
 * "legacy" (older stored results): only Perplexity answers have numbers. When the text numbers its sources in any order or with
 * gaps ("[5] … [2] … [7]"), Perplexity counted them by place in its list, which is what the store kept. When they come exactly
 * as 1, 2, 3 … (Perplexity may have renumbered them), only a number smaller than the place of its source can have come from
 * the core (the store's filler is never smaller than the place); every other number may be the filler and is dropped.
 */
export function sourceNumbers(sources: readonly Source[], context: NumberingContext): (number | undefined)[] {
  if (context.numbering === "index") return sources.map((s) => sourceIndexOf(s));
  if (context.engine !== "perplexity") return sources.map(() => undefined);
  const order = markerOrder(context.text ?? "");
  if (order.length === 0) return sources.map(() => undefined);
  const inOrder = order.every((n, i) => n === i + 1);
  return sources.map((s, i) => {
    const n = sourceIndexOf(s);
    if (n === undefined) return undefined;
    return !inOrder || n < i + 1 ? n : undefined;
  });
}

/**
 * Sources of one answer for the page. Only http(s) links, without tracking parts. Each page once; its numbers come from
 * sourceNumbers() (by default only the core's `index`). A number that two different pages carry is dropped from both.
 */
export function sourcesForPage(
  sources: readonly Source[] | undefined,
  context: NumberingContext = { numbering: "index" },
): SourceView[] {
  const list = sources ?? [];
  const numbers = sourceNumbers(list, context);
  const out: SourceView[] = [];
  const byKey = new Map<string, SourceView>();
  list.forEach((source, position) => {
    if (typeof source?.url !== "string" || !/^https?:\/\//i.test(source.url)) return;
    const ref = numbers[position];
    const url = withoutTracking(source.url);
    const key = listKey(url);
    const known = byKey.get(key);
    if (known) {
      if (ref !== undefined && !known.refs.includes(ref)) known.refs.push(ref);
      return;
    }
    const rawDomain = (
      typeof source.domain === "string" && source.domain ? source.domain : (hostOfUrl(url) ?? "")
    ).toLowerCase().replace(/^www\./, "");
    const domain = readableHost(rawDomain);
    const title = typeof source.title === "string" ? source.title.trim().replace(/\s+/g, " ") : "";
    const lower = title.toLowerCase();
    const titled = title !== "" && !junkTitle(title) && ![rawDomain, `www.${rawDomain}`, domain, `www.${domain}`].includes(lower);
    const view: SourceView = {
      url,
      domain,
      site: rawDomain ? siteOf(rawDomain) : "",
      label: titled ? (title.length > MAX_LABEL_CHARS ? `${title.slice(0, MAX_LABEL_CHARS - 3)}...` : title) : readableAddress(url),
      titled,
      refs: ref === undefined ? [] : [ref],
    };
    byKey.set(key, view);
    out.push(view);
  });
  // Never two pages with the same number
  const carriers = new Map<number, number>();
  for (const view of out) for (const ref of view.refs) carriers.set(ref, (carriers.get(ref) ?? 0) + 1);
  for (const view of out) {
    view.refs = view.refs.filter((ref) => carriers.get(ref) === 1).sort((a, b) => a - b);
  }
  return out;
}

function hostOfUrl(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** A website the AIs used, counted in answers: each answer counts a website once, however many of its pages it used. */
export interface SiteCount {
  /** The registrable domain, lower case, as the core writes it: "g2.com". */
  key: string;
  /** As people read it: "bodenacherküchen.ch". */
  label: string;
  count: number;
}

export interface SourceCounts {
  /** Usable answers with at least one page of the own website among their sources. */
  own: number;
  /** Directories, review sites and platforms (Google, Wikipedia, LinkedIn …), most used first. */
  directories: SiteCount[];
  /** Every other website: other companies, their shops and blogs, most used first. */
  companies: SiteCount[];
}

/**
 * Counts the websites the AIs used, from the pages the page lists under each usable answer. The own website is left out of the
 * lists and counted apart. A platform that is the own site of a company the AIs recommended (microsoft.com for "Microsoft
 * Forms") counts as a company.
 */
export function countSources(
  answers: readonly { status: string; sources: readonly SourceView[] }[],
  own: OwnRules,
  competitorSites: ReadonlySet<string> = new Set(),
): SourceCounts {
  const counts = new Map<string, number>();
  let ownCount = 0;
  for (const answer of answers) {
    if (answer.status !== "ok") continue;
    const sites = new Set(answer.sources.map((s) => s.site).filter((s) => s !== ""));
    let usedOwn = false;
    for (const site of sites) {
      if (isOwn(site, own)) {
        usedOwn = true;
        continue;
      }
      counts.set(site, (counts.get(site) ?? 0) + 1);
    }
    // A subdomain page of the own website (blog.example.com) has another site key only when the site rule differs
    if (!usedOwn && answer.sources.some((s) => isOwn(s.url, own))) usedOwn = true;
    if (usedOwn) ownCount += 1;
  }
  const ranked = [...counts.entries()]
    .map(([key, count]) => ({ key, label: readableHost(key), count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  const isDirectory = (key: string) => isDirectoryOrPlatform(key) && !competitorSites.has(key);
  return {
    own: ownCount,
    directories: ranked.filter((s) => isDirectory(s.key)),
    companies: ranked.filter((s) => !isDirectory(s.key)),
  };
}
