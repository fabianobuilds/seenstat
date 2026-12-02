// The measurement method. PURE: no network. Every report relies on "mentioned", "cited" and "position" meaning the same thing.
//
// Three things, strictly apart (a citation is not a mention):
//   mentioned  The company is in the TEXT of the answer, by name (whole word) or with its own domain. The model RECOMMENDS it.
//   cited      An own page is among the SOURCES of the answer. The model READ it.
//   position   Rank of the company among the provider domains named in the text, in order of first appearance.
//              null when the company is not in the text with an own domain.
//
// Platforms, directories and media (Google, LinkedIn, Wikipedia, YouTube, Reddit, review sites ...) are not providers.
// Rates are always shown with their count and a 95 % Wilson interval, because a single AI answer is a sample, not a fact.

import { hostOf, isOwn, stripWww, type HostRule } from "./domain";
import type { Source } from "./types";

export interface AnalyzeRules {
  /** Own hosts. */
  hostRules: readonly HostRule[];
  /** How the company is called in text, matched as whole words. */
  brandTerms: readonly string[];
}

export interface Analysis {
  mentioned: boolean;
  cited: boolean;
  position: number | null;
  /** Provider domains in text order, platforms excluded, own included. At most MAX_PROVIDERS, plus the own one if later. */
  providerDomains: string[];
}

/** At most this many provider domains are kept per answer. Sources are all kept: the footnote numbers point into them. */
export const MAX_PROVIDERS = 20;

/**
 * Platforms, directories, review and comparison sites and media that show up in answers but are not providers. Compared
 * against every domain label except the ending: "de.linkedin.com" and "maps.google.com" are platforms, "google-ads-agency.com"
 * is not. This applies to providers in the TEXT only. Sources keep platforms: there they show where the AIs read.
 * Directories for trades in Switzerland, Germany and Austria added 2026-12-02 from the sources of real answers (daibau,
 * marktindex, handwerker.ch, schreinervergleich and others) and the common portals of the three countries.
 */
export const PLATFORMS: readonly string[] = [
  "google", "wikipedia", "wikidata", "wikimedia", "youtube", "linkedin", "facebook", "instagram", "reddit", "x", "twitter", "tiktok",
  "pinterest", "xing", "quora", "medium", "substack",
  "openai", "chatgpt", "anthropic", "claude", "perplexity", "gemini", "bing",
  "trustpilot", "provenexpert", "clutch", "sortlist", "kununu", "indeed", "glassdoor", "yelp", "tripadvisor", "g2", "capterra",
  "getapp", "softwareadvice", "producthunt", "bbb", "yellowpages", "gelbeseiten", "local", "houzz", "thumbtack",
  "search", "localsearch", "moneyhouse", "ranq", "ofri", "comparis", "renovero", "cylex", "hotfrog", "11880", "dasoertliche",
  "herold", "firmenabc", "jameda", "doctolib",
  // Trades and local businesses: Switzerland
  "daibau", "marktindex", "handwerker", "schreinervergleich", "buildigo", "zefix", "holzbranche-aktuell",
  // Germany
  "myhammer", "my-hammer", "werkenntdenbesten", "check24", "aroundhome", "blauarbeit", "instapro", "homify", "golocal", "dastelefonbuch",
  "meinestadt", "kennstdueinen", "ausgezeichnet", "wlw", "northdata", "firmenwissen", "branchenbuch",
  // Austria (herold and firmenabc above)
  "wko",
  // Company data and software comparison
  "indexbox", "dnb", "crunchbase", "trustradius", "omr",
  // Media: Switzerland, Germany, Austria
  "srf", "nzz", "tagesanzeiger", "bernerzeitung", "watson", "blick", "20min", "spiegel", "faz", "sueddeutsche", "derstandard", "orf",
  "github", "stackoverflow", "t3n", "heise", "horizont", "forbes", "techcrunch", "w3c", "schema",
];

/**
 * Whole sites that are directories although their label is a word a company could carry too. schreiner.ch is the Swiss
 * carpenters' association with its member directory (in 30 of 64 measured answers for a carpenter in the Emmental).
 */
export const PLATFORM_SITES: readonly string[] = ["schreiner.ch"];

/**
 * Endings at which a domain WITHOUT http(s) is recognised in running text. Deliberately a fixed list: an open pattern would take
 * "e.g", "Node.js" or "index.html" for domains. Code-file endings (js, ts, py, sh, md, rs, go) are never on it.
 */
export const TEXT_TLDS: readonly string[] = [
  "com", "net", "org", "io", "ai", "co", "app", "dev", "tech", "studio", "design", "group", "info", "biz", "xyz", "cloud",
  "agency", "digital", "media", "marketing", "online", "shop", "store",
  "ch", "de", "at", "li", "eu", "swiss", "gmbh", "fr", "it", "uk", "nl", "be", "lu", "es", "pt", "se", "no", "dk", "fi", "pl", "cz",
  "us", "ca", "au", "nz", "ie", "in", "jp", "me", "tv", "fm", "gg",
];

/** Either a URL with http(s) (any ending) or a bare domain with a known ending. Never after @ (e-mail address). */
const DOMAIN_IN_TEXT = new RegExp(
  `https?:\\/\\/([^\\s/?#)\\]>"'<,;!*|:]+)|(?<![\\p{L}\\p{N}@._-])((?:[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]*[\\p{L}\\p{N}])?\\.)+(?:${TEXT_TLDS.join("|")}))(?![\\p{L}\\p{N}-])`,
  "giu",
);

/** All hosts in the text, without www, in order of first appearance, no duplicates. */
export function domainsInText(text: string): string[] {
  const order: string[] = [];
  for (const match of text.matchAll(DOMAIN_IN_TEXT)) {
    const host = hostOf(match[1] ?? match[2]);
    if (!host) continue;
    const domain = stripWww(host);
    if (!order.includes(domain)) order.push(domain);
  }
  return order;
}

/** Words a platform adds to its name for one country or language: "cylex-swiss" is Cylex, "trustpilot-de" is Trustpilot. */
const PLATFORM_COUNTRY_PARTS: ReadonlySet<string> = new Set([
  "swiss", "schweiz", "suisse", "svizzera", "ch", "de", "at", "li", "austria", "oesterreich", "germany", "deutschland", "fr", "france",
  "it", "italia", "nl", "be", "uk", "us", "usa", "eu", "europe", "international", "global",
]);

/** A label made of a platform name of at least 4 letters and words for a country: "cylex-swiss". */
const platformOfCountry = (label: string): boolean => {
  const [first, ...rest] = label.split("-");
  return first !== undefined && first.length >= 4 && rest.length > 0 && PLATFORMS.includes(first) && rest.every((part) => PLATFORM_COUNTRY_PARTS.has(part));
};

/**
 * Platform, directory or medium instead of a provider: one domain label (except the ending) is a known platform name, also with
 * words for a country after it ("cylex-swiss.ch"), or the site is one of PLATFORM_SITES.
 */
export function isPlatform(domain: string): boolean {
  const lower = domain.toLowerCase().replace(/\.$/, "");
  const labels = lower.split(".").slice(0, -1);
  if (labels.some((label) => PLATFORMS.includes(label) || platformOfCountry(label))) return true;
  return PLATFORM_SITES.some((site) => lower === site || lower.endsWith(`.${site}`));
}

const SPECIAL = /[.*+?^${}()|[\]\\]/g;

/**
 * Is one of the terms in the text as a WHOLE WORD? Case does not matter, several spaces do not matter, a possessive s is allowed
 * ("Acme's"). Never inside a word: "elga" is not in "Helga", "opix" is not in "Opixel".
 */
export function termInText(text: string, terms: readonly string[]): boolean {
  for (const raw of terms) {
    const term = raw.trim();
    if (term === "") continue;
    const pattern = term.split(/\s+/).map((part) => part.replace(SPECIAL, "\\$&")).join("\\s+");
    if (new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?:['’]?s)?(?![\\p{L}\\p{N}])`, "iu").test(text)) return true;
  }
  return false;
}

/** Tracking parameters that say nothing about the page (ChatGPT adds utm_source=openai to every cited URL). */
function cleanUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const name of [...u.searchParams.keys()]) if (/^utm_/i.test(name)) u.searchParams.delete(name);
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * A real title, or null: a "title" that only repeats the domain or the URL (Gemini sends the domain as title) is none.
 */
function realTitle(title: unknown, url: string, domain: string): string | null {
  if (typeof title !== "string") return null;
  const t = title.replace(/\s+/g, " ").trim();
  if (t === "") return null;
  const plain = t.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
  const bareUrl = url.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
  if (plain === domain.toLowerCase() || plain === bareUrl) return null;
  return t.slice(0, 300);
}

/**
 * Cited sources in the order of the answer, each URL once, all of them. Unreadable entries are skipped. A repeat of a
 * URL adds what the first entry lacked: its title, its reference number (`index`, "[13]" in the text). A title that only
 * repeats the domain is dropped.
 */
export function sourcesFrom(input: ReadonlyArray<{ url: string; title?: string | null; index?: number }>): Source[] {
  const byUrl = new Map<string, Source>();
  const sources: Source[] = [];
  for (const { url, title, index } of input) {
    if (typeof url !== "string") continue;
    const host = hostOf(url);
    if (!host) continue;
    const clean = cleanUrl(url.trim());
    const domain = stripWww(host);
    const t = realTitle(title, clean, domain);
    const n = typeof index === "number" && Number.isInteger(index) && index > 0 ? index : undefined;
    const known = byUrl.get(clean);
    if (known) {
      if (!known.title && t) known.title = t;
      if (known.index === undefined && n !== undefined) known.index = n;
      continue;
    }
    const source: Source = { url: clean, domain, title: t };
    if (n !== undefined) source.index = n;
    byUrl.set(clean, source);
    sources.push(source);
  }
  return sources;
}

/** Evaluates one answer. */
export function analyzeAnswer(text: string, sources: readonly Source[], rules: AnalyzeRules): Analysis {
  const all = domainsInText(text)
    .filter((domain) => !isPlatform(domain))
    .map((domain, i) => ({ domain, position: i + 1, own: isOwn(domain, rules.hostRules) }));

  const own = all.find((a) => a.own) ?? null;
  // Keep at most MAX_PROVIDERS. If the own entry comes later, it is kept anyway (with its real position).
  const kept = all.slice(0, MAX_PROVIDERS);
  if (own && own.position > MAX_PROVIDERS) kept.push(own);

  return {
    mentioned: own !== null || termInText(text, rules.brandTerms),
    cited: sources.some((s) => isOwn(s.url, rules.hostRules) || isOwn(s.domain, rules.hostRules)),
    position: own?.position ?? null,
    providerDomains: kept.map((k) => k.domain),
  };
}

// Statistics -------------------------------------------------------------------------------------------------------

/**
 * Wilson score interval (95 %) of a rate, as SHARES 0 to 1. With few answers it is wide, and that is the point:
 * 2 of 27 is not "7 %", it is "somewhere between 2 and 23 %".
 */
export function wilson(hits: number, total: number): [number, number] {
  if (!Number.isFinite(hits) || !Number.isFinite(total) || total <= 0) return [0, 0];
  const z = 1.959963985;
  const p = Math.min(1, Math.max(0, hits / total));
  const denominator = 1 + (z * z) / total;
  const centre = (p + (z * z) / (2 * total)) / denominator;
  const spread = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denominator;
  // At the edges the bound is exactly 0 or 1. Floating point would leave noise like 1.4e-17 there.
  return [p <= 0 ? 0 : Math.max(0, centre - spread), p >= 1 ? 1 : Math.min(1, centre + spread)];
}

/** If two intervals overlap, the difference between the two rates is NOT established. */
export function intervalsOverlap(a: readonly [number, number], b: readonly [number, number]): boolean {
  return a[0] <= b[1] && b[0] <= a[1];
}

/** Upper median (with an even count the higher of the two middle values). null for an empty list. */
export function median(numbers: readonly number[]): number | null {
  if (numbers.length === 0) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? null;
}
