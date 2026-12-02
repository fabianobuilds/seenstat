// Reads the homepage of a domain: title, description, site name, headings, language, the start of the text, and when asked the
// AI search robots its robots.txt blocks. Free, one request (plus redirects), one more for robots.txt.
//
// The domain comes from whoever types it, also on a public web form, so this is careful:
//   - only http and https, ports 80 and 443, no IP literals, no local host names, at most 4 redirects, 10 seconds, about
//     2 MB, HTML only. It never throws: anything unusable gives null. 2 MB and not less: some sites stream their title and
//     description after a megabyte of body (measured 2026-12-02 on a big product site: the title at byte 959'000 in one
//     response, at byte 43'000 in the next).
//   - the connection is BOUND to the checked address: the host name is resolved once per request, every address must be
//     public (isPublicAddress), and the socket connects to exactly that address. There is no second, unchecked resolution
//     that DNS rebinding could use, also not after a redirect. Any DNS error refuses the request (closed on failure).
//   - parsing is linear in the size of the page: no regular expression scans to the end once per unclosed tag.
//
// Tests can inject `fetch`. Then the host is resolved and checked before each request, but fetch resolves it again by itself:
// that path cannot rule out rebinding and is meant for tests only. Production callers pass no fetch.

import type { LookupFunction } from "node:net";
import { isPublicAddress } from "./address";
import { blockedBots } from "./robots";

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
/** Characters of visible text kept from the homepage. */
export const PAGE_TEXT_CHARS = 2000;
const ROBOTS_TIMEOUT_MS = 5_000;
/** A robots.txt larger than this is not judged: the groups after the cut could block a robot. */
const ROBOTS_MAX_BYTES = 128 * 1024;
const MAX_REDIRECTS = 4;
const USER_AGENT = "Mozilla/5.0 (compatible; seenstat/0.1; AI visibility check)";
/** A tag longer than this is not read for attributes. */
const MAX_TAG_CHARS = 4000;
const MAX_META_TAGS = 400;
/** Links read for tel: addresses. */
const MAX_LINK_TAGS = 1000;

export interface PageInfo {
  url: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  /** h1 to h3 in document order, at most 15. */
  headings: string[];
  /**
   * The first h1: what the page says it is about, unlike the menu headings that often come first in `headings` ("Platform",
   * "Tools"). null when the page has none. Optional addition, 2026-12-02 (round 6).
   */
  firstHeading?: string | null;
  lang: string | null;
  /**
   * Where the business is, as found on the page: JSON-LD address and area served, geo meta tags, postal code with town in the
   * visible text ("3550 Langnau im Emmental", "Austin, TX"). At most 4, hints only. Optional addition, 2026-12-01.
   */
  places?: string[];
  /**
   * The start of the visible text of the main content, at most PAGE_TEXT_CHARS (about 2000) characters: enough for the offers a
   * small business lists on its homepage, which the drafted questions must quote. Optional addition, 2026-12-01.
   */
  text?: string | null;
  /**
   * AI search robots (AI_SEARCH_BOTS) that the robots.txt of the site blocks for "/": empty when none, absent when robots.txt was
   * not read or could not be read. Only filled when readHomepage is asked for it (`robots: true`). Optional addition, 2026-12-02.
   */
  blockedBots?: string[];
  /**
   * Whether the homepage shows a street address with house number and postal code, and a phone number, anywhere in the page
   * (header and footer too, JSON-LD, tel: links). contactOf. Optional addition, 2026-12-02 (round 7).
   */
  contact?: { address: boolean; phone: boolean };
}

export interface ReadPageOptions {
  /** For tests only: requests go through this fetch, after a DNS check that cannot rule out rebinding. */
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  /** Resolves a host name to IP addresses. Default: node:dns lookup. An error or an empty list refuses the request. */
  resolve?: (host: string) => Promise<string[]>;
  /** Which addresses may be connected to. Default isPublicAddress. For tests only. */
  addressAllowed?: (address: string) => boolean;
  /** Ports allowed besides 80 and 443. For tests only. */
  ports?: readonly number[];
  signal?: AbortSignal;
  /** Also read /robots.txt of the host that served the page and fill `blockedBots`. Default false. */
  robots?: boolean;
  /** Time limit for robots.txt, default 5 seconds. */
  robotsTimeoutMs?: number;
}

// Host names and addresses ------------------------------------------------------------------------------------------------

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** Host names that must never be fetched, before any DNS: IP literals, localhost, local and internal suffixes, no dot. */
export function isBlockedHostName(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (h === "" || !h.includes(".") || h.includes(":")) return true;
  if (IPV4.test(h)) return true;
  if (/^\d+$/.test(h.replace(/\./g, ""))) return true;
  return /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|home\.arpa|test|invalid|example)$/.test(h);
}

/** All addresses of a host from node:dns. Any error gives an empty list, so nothing is fetched. */
export async function defaultResolve(host: string): Promise<string[]> {
  try {
    const dns = await import("node:dns/promises");
    const found = await dns.lookup(host, { all: true, verbatim: true });
    return found.map((f) => f.address);
  } catch {
    return [];
  }
}

/** Raised when a host resolves to nothing, fails to resolve, or resolves to an address that may not be fetched. */
export class RefusedAddressError extends Error {
  readonly code = "ESEENSTAT_REFUSED";
  constructor(host: string) {
    super(`Refused to connect to ${host}: no public address.`);
    this.name = "RefusedAddressError";
  }
}

/** The host has no address at all (or DNS failed): nothing is fetched there, but another start address may still work. */
export class HostNotFoundError extends Error {
  readonly code = "ESEENSTAT_NOT_FOUND";
  constructor(host: string) {
    super(`No address found for ${host}.`);
    this.name = "HostNotFoundError";
  }
}

const isRefused = (error: unknown): boolean =>
  error instanceof RefusedAddressError || (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ESEENSTAT_REFUSED");

async function checkedAddresses(host: string, resolve: (host: string) => Promise<string[]>, allowed: (a: string) => boolean): Promise<string[]> {
  let addresses: unknown;
  try {
    addresses = await resolve(host);
  } catch {
    addresses = [];
  }
  const list = Array.isArray(addresses) ? addresses.filter((a): a is string => typeof a === "string") : [];
  if (list.length === 0) throw new HostNotFoundError(host);
  if (!list.every((a) => allowed(a))) throw new RefusedAddressError(host);
  return list;
}

function urlAllowed(url: URL, ports: ReadonlySet<string>): boolean {
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.username || url.password) return false;
  if (!ports.has(url.port)) return false;
  return !isBlockedHostName(url.hostname);
}

// Two ways to fetch one URL --------------------------------------------------------------------------------------------------

interface PageResponse {
  status: number;
  header: (name: string) => string | null;
  /** The body, decompressed, at most maxBytes. */
  bytes: (maxBytes: number) => Promise<Uint8Array>;
  discard: () => void;
}

/** `accept` replaces the Accept header (robots.txt asks for plain text). */
type Getter = (url: URL, signal: AbortSignal, accept?: string) => Promise<PageResponse>;

const REQUEST_HEADERS = { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" } as const;
const headersFor = (accept?: string) => ({ ...REQUEST_HEADERS, ...(accept ? { Accept: accept } : {}) });

function concat(chunks: readonly Uint8Array[], max: number): Uint8Array {
  const size = Math.min(max, chunks.reduce((s, c) => s + c.byteLength, 0));
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, Math.min(chunk.byteLength, size - offset));
    all.set(part, offset);
    offset += part.byteLength;
    if (offset >= size) break;
  }
  return all;
}

/** Through an injected fetch (tests): the host is checked first, fetch resolves it again by itself. */
function viaFetch(fetchFn: typeof fetch, resolve: (host: string) => Promise<string[]>, allowed: (a: string) => boolean): Getter {
  return async (url, signal, accept) => {
    await checkedAddresses(url.hostname, resolve, allowed);
    const response = await fetchFn(url.toString(), { method: "GET", redirect: "manual", signal, headers: headersFor(accept) });
    return {
      status: response.status,
      header: (name) => response.headers.get(name),
      discard: () => void response.body?.cancel().catch(() => undefined),
      bytes: async (maxBytes) => {
        if (!response.body) return new TextEncoder().encode((await response.text()).slice(0, maxBytes));
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          while (size < maxBytes) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            size += value.byteLength;
          }
        } finally {
          await reader.cancel().catch(() => undefined);
        }
        return concat(chunks, maxBytes);
      },
    };
  };
}

/**
 * A lookup for node:http and node:https that resolves once, refuses unless every address is allowed, and hands exactly those
 * addresses to the socket. Exported for tests.
 */
export function boundLookup(resolve: (host: string) => Promise<string[]>, allowed: (a: string) => boolean): LookupFunction {
  return ((hostname: string, options: { family?: number | string; all?: boolean } | undefined, callback: (...args: unknown[]) => void) => {
    void (async () => {
      const { isIP } = await import("node:net");
      let list: Array<{ address: string; family: number }>;
      try {
        const addresses = await checkedAddresses(hostname, resolve, allowed);
        const family = options?.family === 4 || options?.family === "IPv4" ? 4 : options?.family === 6 || options?.family === "IPv6" ? 6 : 0;
        list = addresses.map((address) => ({ address, family: isIP(address) })).filter((a) => a.family !== 0 && (family === 0 || a.family === family));
        if (list.length === 0) throw new RefusedAddressError(hostname);
      } catch (error) {
        callback(error instanceof Error ? error : new RefusedAddressError(hostname));
        return;
      }
      const first = list[0] as { address: string; family: number };
      if (options?.all) callback(null, list);
      else callback(null, first.address, first.family);
    })();
  }) as unknown as LookupFunction;
}

/** Through node:http(s) with the bound lookup: the default. Decompresses gzip, deflate and brotli itself, up to maxBytes. */
function viaBoundConnection(resolve: (host: string) => Promise<string[]>, allowed: (a: string) => boolean): Getter {
  const lookup = boundLookup(resolve, allowed);
  return async (url, signal, accept) => {
    const { isIP } = await import("node:net");
    // An IP literal never goes through lookup: refuse it here as well (isBlockedHostName already does).
    if (isIP(url.hostname.replace(/^\[|\]$/g, "")) !== 0) throw new RefusedAddressError(url.hostname);
    const http = url.protocol === "https:" ? await import("node:https") : await import("node:http");
    const zlib = await import("node:zlib");
    const { pipeline } = await import("node:stream");
    const res = await new Promise<import("node:http").IncomingMessage>((done, fail) => {
      const req = http.request(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port === "" ? undefined : Number(url.port),
          path: `${url.pathname}${url.search}`,
          method: "GET",
          headers: { ...headersFor(accept), "Accept-Encoding": "gzip, deflate, br" },
          agent: false,
          lookup,
          signal,
        },
        done,
      );
      req.on("error", fail);
      req.end();
    });
    const header = (name: string): string | null => {
      const value = res.headers[name.toLowerCase()];
      return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
    };
    return {
      status: res.statusCode ?? 0,
      header,
      discard: () => res.destroy(),
      bytes: async (maxBytes) => {
        const encoding = (header("content-encoding") ?? "identity").trim().toLowerCase();
        let stream: NodeJS.ReadableStream = res;
        if (encoding === "gzip" || encoding === "x-gzip" || encoding === "deflate" || encoding === "br") {
          const decoder = encoding === "br" ? zlib.createBrotliDecompress() : encoding === "deflate" ? zlib.createInflate() : zlib.createGunzip();
          pipeline(res, decoder, () => undefined);
          stream = decoder;
        } else if (encoding !== "identity" && encoding !== "") {
          res.destroy();
          return new Uint8Array(0);
        }
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          for await (const chunk of stream as AsyncIterable<Uint8Array>) {
            chunks.push(chunk);
            size += chunk.byteLength;
            if (size >= maxBytes) break;
          }
        } finally {
          res.destroy();
        }
        return concat(chunks, maxBytes);
      },
    };
  };
}

// HTML reading, linear --------------------------------------------------------------------------------------------------------

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", hellip: "...", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,8}|#\d{1,8}|[a-z]{1,10});/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** ASCII lower case of the same length, so positions found in it are positions in the original. */
const asciiLower = (s: string) => s.replace(/[A-Z]+/g, (m) => m.toLowerCase());

/**
 * Removes tags: a "<" followed by a letter, "/", "!" or "?" starts a tag that ends at the next ">"; a tag that never closes
 * ends the text. A "<" before anything else ("5 < 7") is text. Linear.
 */
export function stripTags(text: string): string {
  const out: string[] = [];
  let pos = 0;
  const start = /<[a-zA-Z/!?]/g;
  for (;;) {
    start.lastIndex = pos;
    const m = start.exec(text);
    if (!m) {
      out.push(text.slice(pos));
      break;
    }
    const gt = text.indexOf(">", m.index + 1);
    out.push(text.slice(pos, m.index));
    if (gt < 0) break;
    out.push(" ");
    pos = gt + 1;
  }
  return out.join("");
}

const tidy = (text: string, max = 300): string => {
  const t = decodeEntities(stripTags(text)).replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Attributes of one tag, names in lower case, the first one of a name wins. Linear. */
export function attributes(tag: string): Map<string, string> {
  const map = new Map<string, string>();
  const n = tag.length;
  let i = 1;
  while (i < n && !/[\s/>]/.test(tag[i] as string)) i += 1;
  while (i < n) {
    while (i < n && /[\s/]/.test(tag[i] as string)) i += 1;
    if (i >= n || tag[i] === ">") break;
    const nameStart = i;
    while (i < n && !/[\s=>/]/.test(tag[i] as string)) i += 1;
    const name = tag.slice(nameStart, i).toLowerCase();
    while (i < n && /\s/.test(tag[i] as string)) i += 1;
    let value = "";
    if (tag[i] === "=") {
      i += 1;
      while (i < n && /\s/.test(tag[i] as string)) i += 1;
      const quote = tag[i];
      if (quote === '"' || quote === "'") {
        const end = tag.indexOf(quote, i + 1);
        value = end < 0 ? tag.slice(i + 1) : tag.slice(i + 1, end);
        i = end < 0 ? n : end + 1;
      } else {
        const valueStart = i;
        while (i < n && !/[\s>]/.test(tag[i] as string)) i += 1;
        value = tag.slice(valueStart, i);
      }
    }
    if (name !== "" && !map.has(name)) map.set(name, value);
  }
  return map;
}

/** Comments and raw-text elements (script, style, noscript, template, svg) removed; JSON-LD blocks kept aside. Linear. */
function stripBlocks(html: string): { clean: string; jsonLd: string[] } {
  const lower = asciiLower(html);
  const out: string[] = [];
  const jsonLd: string[] = [];
  const open = /<!--|<(script|style|noscript|template|svg)\b/g;
  let pos = 0;
  for (;;) {
    open.lastIndex = pos;
    const m = open.exec(lower);
    if (!m) break;
    out.push(html.slice(pos, m.index), " ");
    const name = m[1];
    if (!name) {
      const end = lower.indexOf("-->", m.index + 4);
      pos = end < 0 ? html.length : end + 3;
      if (end < 0) break;
      continue;
    }
    const close = lower.indexOf(`</${name}`, m.index + name.length + 1);
    const gt = close < 0 ? -1 : lower.indexOf(">", close);
    if (close < 0 || gt < 0) {
      // Never closed: like a browser, the rest belongs to the element.
      pos = html.length;
      break;
    }
    if (name === "script") {
      const openEnd = lower.indexOf(">", m.index);
      if (openEnd >= 0 && openEnd < close && openEnd - m.index <= MAX_TAG_CHARS) {
        const type = attributes(html.slice(m.index, openEnd + 1)).get("type")?.trim().toLowerCase();
        if (type === "application/ld+json") jsonLd.push(html.slice(openEnd + 1, close));
      }
    }
    pos = gt + 1;
  }
  out.push(html.slice(pos));
  return { clean: out.join(""), jsonLd };
}

/** Opening tags of one name, at most `max`, each at most MAX_TAG_CHARS long. Linear. */
function tagsNamed(html: string, lower: string, name: string, max: number): string[] {
  const out: string[] = [];
  const open = new RegExp(`<${name}\\b`, "g");
  let pos = 0;
  while (out.length < max) {
    open.lastIndex = pos;
    const m = open.exec(lower);
    if (!m) break;
    const gt = lower.indexOf(">", m.index);
    if (gt < 0) break;
    if (gt - m.index <= MAX_TAG_CHARS) out.push(html.slice(m.index, gt + 1));
    pos = gt + 1;
  }
  return out;
}

/** The first element of a name: its opening tag and its content up to the matching close, or null. Linear. */
function firstElement(html: string, lower: string, name: string, from = 0): { tag: string; content: string } | null {
  const open = new RegExp(`<${name}\\b`, "g");
  open.lastIndex = from;
  const m = open.exec(lower);
  if (!m) return null;
  const openEnd = lower.indexOf(">", m.index);
  if (openEnd < 0) return null;
  const close = lower.indexOf(`</${name}`, openEnd + 1);
  if (close < 0) return null;
  return { tag: html.slice(m.index, openEnd + 1), content: html.slice(openEnd + 1, close) };
}

/**
 * h1 to h3 in order, and the first h1. An unclosed level is never searched again, so each character is looked at a bounded
 * number of times.
 */
function headingsOf(html: string, lower: string): { headings: string[]; firstHeading: string | null } {
  const headings: string[] = [];
  let firstHeading: string | null = null;
  const open = /<h([1-3])\b/g;
  const unclosed = new Set<string>();
  let pos = 0;
  while (headings.length < 15) {
    open.lastIndex = pos;
    const m = open.exec(lower);
    if (!m) break;
    const level = m[1] as string;
    const openEnd = lower.indexOf(">", m.index);
    if (openEnd < 0) break;
    if (unclosed.has(level)) {
      pos = openEnd + 1;
      continue;
    }
    const close = lower.indexOf(`</h${level}`, openEnd + 1);
    if (close < 0) {
      unclosed.add(level);
      pos = openEnd + 1;
      continue;
    }
    const text = tidy(html.slice(openEnd + 1, close), 150);
    if (text !== "" && level === "1" && firstHeading === null) firstHeading = text;
    if (text !== "" && !headings.includes(text)) headings.push(text);
    const gt = lower.indexOf(">", close);
    pos = gt < 0 ? lower.length : gt + 1;
  }
  return { headings, firstHeading };
}

/** Visible text without navigation, header, forms and buttons. Unclosed elements stay. Linear. */
function visibleText(part: string): string {
  const lower = asciiLower(part);
  const out: string[] = [];
  const open = /<(nav|header|form|button|select)\b/g;
  const unclosed = new Set<string>();
  let pos = 0;
  let copied = 0;
  for (;;) {
    open.lastIndex = pos;
    const m = open.exec(lower);
    if (!m) break;
    const name = m[1] as string;
    if (unclosed.has(name)) {
      pos = m.index + name.length + 1;
      continue;
    }
    const close = lower.indexOf(`</${name}`, m.index + name.length + 1);
    const gt = close < 0 ? -1 : lower.indexOf(">", close);
    if (close < 0 || gt < 0) {
      unclosed.add(name);
      pos = m.index + name.length + 1;
      continue;
    }
    out.push(part.slice(copied, m.index), " ");
    copied = gt + 1;
    pos = gt + 1;
  }
  out.push(part.slice(copied));
  return decodeEntities(stripTags(out.join(""))).replace(/\s+/g, " ").trim();
}

// Places ------------------------------------------------------------------------------------------------------------

const MAX_PLACES = 4;
const PLACE_KEYS = new Set(["addresslocality", "addressregion", "areaserved"]);

/** Town and region values from JSON-LD blocks (schema.org PostalAddress, areaServed). */
function placesFromJsonLd(blocks: readonly string[]): string[] {
  const out: string[] = [];
  for (const block of blocks.slice(0, 20)) {
    let data: unknown;
    try {
      data = JSON.parse(block);
    } catch {
      continue;
    }
    let budget = 2000;
    const walk = (value: unknown, key: string | null, depth: number) => {
      if (budget-- <= 0 || depth > 8 || value === null || value === undefined) return;
      if (typeof value === "string") {
        if (key && PLACE_KEYS.has(key.toLowerCase())) out.push(value);
        return;
      }
      if (Array.isArray(value)) {
        for (const v of value) walk(v, key, depth + 1);
        return;
      }
      if (typeof value === "object") {
        const obj = value as Record<string, unknown>;
        // areaServed can be {"@type": "City", "name": "Bern"}.
        if (key && PLACE_KEYS.has(key.toLowerCase()) && typeof obj.name === "string") out.push(obj.name);
        const locality = typeof obj.addressLocality === "string" ? obj.addressLocality : null;
        const code = typeof obj.postalCode === "string" || typeof obj.postalCode === "number" ? String(obj.postalCode) : null;
        if (locality && code) out.push(`${code} ${locality}`);
        for (const [k, v] of Object.entries(obj)) if (!(locality && code && k === "addressLocality")) walk(v, k, depth + 1);
      }
    };
    walk(data, null, 0);
  }
  return out;
}

const NOT_A_TOWN = new Set([
  "alle", "all", "rights", "copyright", "jahre", "jahren", "years", "kunden", "projekte", "mitarbeiter", "mitarbeitende", "franken",
  "chf", "eur", "euro", "usd", "stück", "was", "wir", "die", "der", "das", "und", "the", "we", "our", "since", "seit", "mal", "times",
]);

/** Postal code with town ("3550 Langnau im Emmental", "8001 Zürich") or "Town, ST 12345" in visible text. */
export function placesFromText(text: string): string[] {
  const out: string[] = [];
  const europe = /(?<![\p{L}\p{N}.,:/#-])(\d{4,5})\s+(\p{Lu}[\p{L}'’.-]{1,40}(?:\s(?:(?:im|am|an\sder|an|bei|ob|in|sur|sous|di|de|del|la|le)\s)?\p{Lu}[\p{L}'’.-]{1,40}){0,2})/gu;
  for (const m of text.matchAll(europe)) {
    const before = text.slice(Math.max(0, (m.index ?? 0) - 16), m.index ?? 0);
    if (/(?:since|seit|depuis|dal|desde|anno|©|copyright|\(c\))\s*$/i.test(before)) continue;
    // A sentence ends at ". ": "1200 Kunden. Besuchen Sie" is not a town.
    const town = (m[2] ?? "").split(/\.\s/)[0]?.replace(/[.,-]+$/, "") ?? "";
    if (town === "" || NOT_A_TOWN.has(town.split(/[\s.]/)[0]?.toLowerCase() ?? "")) continue;
    out.push(`${m[1]} ${town}`);
    if (out.length >= 20) break;
  }
  for (const m of text.matchAll(/(\p{Lu}[\p{L}.'’ -]{1,28}),\s*([A-Z]{2})\s+\d{5}(?:-\d{4})?(?!\d)/gu)) {
    out.push(`${(m[1] ?? "").trim()}, ${m[2]}`);
    if (out.length >= 40) break;
  }
  return out;
}

// Address and phone ----------------------------------------------------------------------------------------------------
//
// A customer, and an AI, can only place a business that says where it is. These checks look for the usual forms in Switzerland,
// Germany, Austria and the USA. They only say whether the page shows them, never what they are: nothing of it is kept.

/** A word with its first letter in either case: "[Ss]trasse". */
const eitherCase = (word: string) => `[${word.charAt(0).toUpperCase()}${word.charAt(0)}]${word.slice(1)}`;
/** Endings of street names in Switzerland, Germany and Austria ("Dorfstrasse", "Bahnhofstr.", "Kirchgasse", "Am Rain"). */
const STREET_ENDING = `(?:${["strasse", "straße", "str\\.", "gasse", "weg", "platz", "allee", "ring", "rain", "matte", "acker", "halde", "graben", "quai", "damm", "ufer", "steig", "stieg", "pfad", "zeile", "chaussee", "markt", "hof", "feld"].map(eitherCase).join("|")})`;
/** Streets named by a word before the name: "Rue du Lac 3", "Via Cantonale 12". */
const STREET_START = `(?:${["rue", "route", "chemin", "avenue", "place", "via", "viale", "piazza", "corso"].map(eitherCase).join("|")})`;
/** A street of Switzerland, Germany or Austria with a house number ("Dorfstrasse 12a", "Rue du Lac 3"), then within 60 characters a postal code with a town. */
const STREET_DACH = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:[\\p{L}.'-]*${STREET_ENDING}|${STREET_START}\\s[\\p{L}' -]{2,30}?)\\s?\\d{1,4}\\s?[a-z]?(?![\\p{L}\\p{N}])[^\\n]{0,60}?(?<![\\p{L}\\p{N}])(?:[A-Z]{1,2}-)?\\d{4,5}\\s+\\p{Lu}\\p{L}`,
  "u",
);
/** A US street address: house number, street with its suffix, then within 80 characters the state and ZIP code ("500 Main St, Austin, TX 78701"). */
const STREET_US =
  /(?<![\p{L}\p{N}])\d{1,6}\s+(?:[NSEW]\.?\s+)?[\p{L}\p{N}][\p{L}\p{N}.' -]{0,40}?\s(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Way|Ct|Court|Pl|Place|Pkwy|Parkway|Hwy|Highway|Ter|Terrace|Cir|Circle|Sq|Square|Trl|Trail)\.?(?![\p{L}])[^\n]{0,80}?(?<![A-Za-z])[A-Z]{2}\s+\d{5}(?:-\d{4})?(?!\d)/u;

/** International numbers of the four markets: +41, +43, +49, +1, also written 0041. */
const PHONE_INTERNATIONAL = /(?<![\p{L}\p{N}+])(?:\+|00)(?:41|43|49|1)(?:[\s.\/-]?\(0\))?(?:[\s.\/()-]{0,3}\d){7,14}(?!\d)/u;
/** A number after a word for phone ("Tel. 034 402 12 34", "Phone: 030 1234567", "Fon 01 234 56 78"). */
const PHONE_LABELLED = /(?<![\p{L}])(?:tel|telefon|telephone|téléphone|telefono|phone|fon|mobile|mobil|natel|handy|call|ruf|☎|📞)\.?\s*(?:nr\.?|no\.?|number)?\s*[:.]?\s*(\+?\(?\d[\d\s().\/-]{5,20}\d)/giu;
/** The Swiss way without a word before it: "034 402 12 34", "079 555 01 23". */
const PHONE_CH = /(?<![\d.,\/-])0\d{2}\s\d{3}\s\d{2}\s\d{2}(?![\d.,\/-])/u;
/** The US way: "(512) 555-0100", "512-555-0100", "512.555.0100". */
const PHONE_US = /(?<![\d.,\/-])(?:\(\d{3}\)\s?|\d{3}[-.])\d{3}[-.]\d{4}(?![\d.,\/-])/u;

const digitCount = (text: string) => (text.match(/\d/g) ?? []).length;

/** Does the text show a phone number in one of the usual forms of Switzerland, Germany, Austria or the USA? PURE. */
export function phoneInText(text: string): boolean {
  if (PHONE_INTERNATIONAL.test(text)) return true;
  for (const m of text.matchAll(PHONE_LABELLED)) {
    const digits = digitCount(m[1] ?? "");
    if (digits >= 7 && digits <= 15) return true;
  }
  return PHONE_CH.test(text) || PHONE_US.test(text);
}

/** Does the text show a street address with house number and postal code (Switzerland, Germany, Austria, USA)? PURE. */
export const addressInText = (text: string): boolean => STREET_DACH.test(text) || STREET_US.test(text);

/** streetAddress (with a postal code or a town) and telephone in JSON-LD blocks. */
function contactFromJsonLd(blocks: readonly string[]): { address: boolean; phone: boolean } {
  let address = false;
  let phone = false;
  for (const block of blocks.slice(0, 20)) {
    let data: unknown;
    try {
      data = JSON.parse(block);
    } catch {
      continue;
    }
    let budget = 2000;
    const walk = (value: unknown, depth: number) => {
      if (budget-- <= 0 || depth > 8 || value === null || typeof value !== "object") return;
      if (Array.isArray(value)) {
        for (const v of value) walk(v, depth + 1);
        return;
      }
      const obj = value as Record<string, unknown>;
      const street = typeof obj.streetAddress === "string" && /\p{L}/u.test(obj.streetAddress);
      const code = typeof obj.postalCode === "string" || typeof obj.postalCode === "number";
      if (street && (code || typeof obj.addressLocality === "string")) address = true;
      if (typeof obj.telephone === "string" && digitCount(obj.telephone) >= 7) phone = true;
      for (const v of Object.values(obj)) walk(v, depth + 1);
    };
    walk(data, 0);
  }
  return { address, phone };
}

/**
 * Whether a page shows a street address with house number and postal code, and a phone number: in its whole visible text
 * (header and footer too), in JSON-LD (streetAddress, telephone) or as a tel: link. PURE.
 */
export function contactOf(bodyText: string, jsonLd: readonly string[], telLinks: readonly string[]): { address: boolean; phone: boolean } {
  const fromJsonLd = contactFromJsonLd(jsonLd);
  return {
    address: fromJsonLd.address || addressInText(bodyText),
    phone: fromJsonLd.phone || telLinks.some((href) => digitCount(href) >= 7) || phoneInText(bodyText),
  };
}

function uniquePlaces(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const v = decodeEntities(raw).replace(/\s+/g, " ").trim();
    if (v.length < 2 || v.length > 60) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
    if (out.length >= MAX_PLACES) break;
  }
  return out;
}

/** Title, description, site name, headings, language, place hints and the start of the text from HTML. PURE, linear. */
export function parsePage(html: string, url: string): PageInfo {
  // Scripts, styles and comments carry no visible text and can contain look-alike tags.
  const { clean, jsonLd } = stripBlocks(html);
  const lower = asciiLower(clean);

  const titleElement = firstElement(clean, lower, "title");
  const title = titleElement ? tidy(titleElement.content, 200) || null : null;

  const metas = tagsNamed(clean, lower, "meta", MAX_META_TAGS).map(attributes);
  const metaContent = (key: "name" | "property", value: string): string | null => {
    for (const attrs of metas) {
      if ((attrs.get(key) ?? "").toLowerCase() !== value) continue;
      const content = attrs.get("content");
      if (content && content.trim() !== "") return tidy(content);
    }
    return null;
  };
  const description = metaContent("name", "description") ?? metaContent("property", "og:description");
  const siteName = metaContent("property", "og:site_name") ?? metaContent("name", "application-name");
  const { headings, firstHeading } = headingsOf(clean, lower);
  const htmlTag = tagsNamed(clean, lower, "html", 1)[0] ?? "";
  const lang = attributes(htmlTag).get("lang")?.trim() || null;

  // Visible text: the main content when marked, without navigation; the whole body for postal codes (often in the footer).
  const bodyOpen = /<body\b/.exec(lower);
  const bodyStart = bodyOpen ? lower.indexOf(">", bodyOpen.index) : -1;
  const body = bodyStart >= 0 ? clean.slice(bodyStart + 1) : clean;
  const main = firstElement(body, asciiLower(body), "main")?.content;
  const mainText = visibleText(main ?? body);
  const text = mainText === "" ? null : mainText.length > PAGE_TEXT_CHARS ? `${mainText.slice(0, PAGE_TEXT_CHARS - 1)}…` : mainText;
  const bodyText = decodeEntities(stripTags(body)).replace(/\s+/g, " ");
  const places = uniquePlaces([
    ...placesFromJsonLd(jsonLd),
    ...[metaContent("name", "geo.placename"), metaContent("name", "geo.region")].filter((p): p is string => p !== null),
    ...placesFromText(bodyText),
  ]);
  const telLinks = tagsNamed(clean, lower, "a", MAX_LINK_TAGS)
    .map((tag) => attributes(tag).get("href")?.trim() ?? "")
    .filter((href) => /^tel:/i.test(href));
  const contact = contactOf(bodyText, jsonLd, telLinks);
  return { url, title, description: description ? description.slice(0, 300) : null, siteName, headings, firstHeading, lang, places, text, contact };
}

function decode(bytes: Uint8Array, contentType: string): string {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? "utf-8";
  let decoder = new TextDecoder("utf-8");
  try {
    decoder = new TextDecoder(charset);
  } catch {
    // Unknown charset label: stay with UTF-8.
  }
  return decoder.decode(bytes);
}

const KNOWN_ENCODINGS: ReadonlySet<string> = new Set(["", "identity", "gzip", "x-gzip", "deflate", "br"]);

/**
 * The AI search robots that the robots.txt of a host blocks for "/" (robots.ts), read the same safe way as the homepage: the
 * bound connection, http and https on the allowed ports, at most 4 redirects, ROBOTS_TIMEOUT_MS, ROBOTS_MAX_BYTES.
 *   - 200 with a text that is not an HTML page: the robots it blocks (an empty file blocks none);
 *   - 404 and 410: there is no robots.txt, so none is blocked (RFC 9309: an unavailable robots.txt allows everything);
 *   - anything else (other status, an HTML page, too large, unknown encoding, timeout, refused address): undefined, unknown.
 * Never throws.
 */
async function robotsOf(pageUrl: URL, get: Getter, ports: ReadonlySet<string>, options: ReadPageOptions): Promise<string[] | undefined> {
  const timeout = AbortSignal.timeout(options.robotsTimeoutMs ?? ROBOTS_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  try {
    let url = new URL("/robots.txt", pageUrl.origin);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (!urlAllowed(url, ports)) return undefined;
      const response = await get(url, signal, "text/plain,*/*;q=0.5");
      if (response.status >= 300 && response.status < 400) {
        const location = response.header("location");
        response.discard();
        if (!location) return undefined;
        url = new URL(location, url);
        continue;
      }
      if (response.status === 404 || response.status === 410) {
        response.discard();
        return [];
      }
      const encoding = (response.header("content-encoding") ?? "").trim().toLowerCase();
      if (response.status < 200 || response.status >= 300 || !KNOWN_ENCODINGS.has(encoding)) {
        response.discard();
        return undefined;
      }
      const bytes = await response.bytes(ROBOTS_MAX_BYTES + 1);
      if (bytes.byteLength > ROBOTS_MAX_BYTES) return undefined;
      // RFC 9309: robots.txt is UTF-8.
      const text = new TextDecoder("utf-8").decode(bytes);
      // A site that answers every address with its homepage has no robots.txt we can read.
      if (/^\s*</.test(text.replace(/^﻿/, ""))) return undefined;
      return blockedBots(text);
    }
  } catch {
    // Unknown, like every other failure.
  }
  return undefined;
}

/**
 * Reads the homepage of a bare domain: https first, then http, then https with "www." (some sites answer only there).
 * With `robots: true` also the robots.txt of the host that served the page (robotsOf). Never throws; null when nothing readable
 * came back.
 */
export async function readHomepage(domain: string, options: ReadPageOptions = {}): Promise<PageInfo | null> {
  const resolve = options.resolve ?? defaultResolve;
  const allowed = options.addressAllowed ?? isPublicAddress;
  const get = options.fetch ? viaFetch(options.fetch, resolve, allowed) : viaBoundConnection(resolve, allowed);
  const ports = new Set(["", "80", "443", ...(options.ports ?? []).map(String)]);
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const starts = [`https://${domain}/`, `http://${domain}/`];
  if (!domain.toLowerCase().startsWith("www.")) starts.push(`https://www.${domain}/`);
  for (const start of starts) {
    const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
    try {
      let url = new URL(start);
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        if (!urlAllowed(url, ports)) return null;
        const response = await get(url, signal);
        if (response.status >= 300 && response.status < 400) {
          const location = response.header("location");
          response.discard();
          if (!location) break;
          url = new URL(location, url);
          continue;
        }
        if (response.status < 200 || response.status >= 300) {
          response.discard();
          break;
        }
        const type = response.header("content-type") ?? "";
        if (type !== "" && !/text\/html|application\/xhtml\+xml/i.test(type)) {
          response.discard();
          break;
        }
        const html = decode(await response.bytes(maxBytes), type);
        const page = parsePage(html, url.toString());
        if (options.robots) {
          const bots = await robotsOf(url, get, ports, options);
          if (bots) page.blockedBots = bots;
        }
        return page;
      }
    } catch (error) {
      // A refused address is refused for http and www as well; a host without address or anything else tries the next start.
      if (isRefused(error)) return null;
    }
    if (options.signal?.aborted) return null;
  }
  return null;
}
