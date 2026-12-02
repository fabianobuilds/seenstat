// Summary of a check. PURE. Only answers with status ok count, every rate carries its count and a 95 % Wilson interval.

import { domainsInText, isPlatform, median, termInText, wilson } from "./analyze";
import { hostOf, isOwn, ownRules, sameSite, siteOf, stripWww } from "./domain";
import { ENGINES, ENGINE_NAMES } from "./models";
import { bestSpelling, nameKey } from "./names";
import { foldWord, TRADE_WORDS } from "./question-words";
import type { Answer, CheckSummary, Engine, EngineSummary, Ranked, Rate } from "./types";

/** A rate with count and 95 % Wilson interval. */
export function rate(hits: number, total: number): Rate {
  return { hits, total, share: total > 0 ? hits / total : 0, ci95: wilson(hits, total) };
}

const MAX_RANKED = 50;

function rank(counts: Map<string, number>): Ranked[] {
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, MAX_RANKED);
}

/**
 * Own domains as seen in the answers: the provider domain at the own position. The summary does not get the checked domain,
 * so it learns it from the answers themselves; every domain of the same site counts as own.
 */
function ownDomains(answers: readonly Answer[]): string[] {
  const own = new Set<string>();
  for (const a of answers) {
    if (a.position === null) continue;
    const d = a.providerDomains[a.position - 1];
    if (d) own.add(d);
  }
  return [...own];
}

export interface SummarizeOptions {
  /** The checked domain. With it, the summary also lists web addresses that look like it written wrongly. */
  domain?: string;
}

export function summarize(answers: Answer[], labels: Partial<Record<Engine, string>> = {}, options: SummarizeOptions = {}): CheckSummary {
  const ok = answers.filter((a) => a.status === "ok");
  const own = ownDomains(ok);
  const isOwnDomain = (d: string) => own.some((o) => sameSite(o, d));

  const present = new Set(answers.map((a) => a.engine));
  const perEngine: EngineSummary[] = ENGINES.filter((e) => present.has(e)).map((engine) => {
    const mine = ok.filter((a) => a.engine === engine);
    const positions = mine.filter((a) => a.mentioned && a.position !== null).map((a) => a.position as number);
    return {
      engine,
      label: labels[engine] ?? ENGINE_NAMES[engine],
      mentioned: rate(mine.filter((a) => a.mentioned).length, mine.length),
      cited: rate(mine.filter((a) => a.cited).length, mine.length),
      medianPosition: median(positions),
    };
  });

  // Each answer counts a site once: "named in n answers", not "named n times". Subdomains count for their site
  // (docs.acme.com and acme.com are one entry); the answers keep the domains exactly as they were written.
  const sources = new Map<string, number>();
  for (const a of ok) for (const d of new Set(a.sources.map((s) => siteOf(s.domain)))) sources.set(d, (sources.get(d) ?? 0) + 1);

  // Names when every counted answer was read for provider names, otherwise the web addresses in the text, as before.
  const byNames = ok.length > 0 && ok.every((a) => Array.isArray(a.providers));
  let competitors: Ranked[];
  if (byNames) {
    competitors = groupProviders(ok, isOwnDomain).ranked;
  } else {
    const counts = new Map<string, number>();
    for (const a of ok) {
      for (const d of new Set(a.providerDomains.filter((x) => !isOwnDomain(x)).map(siteOf))) counts.set(d, (counts.get(d) ?? 0) + 1);
    }
    competitors = rank(counts).map((r) => ({ ...r, domain: r.key }));
  }

  const misspelled = options.domain ? misspelledDomains(answers, options.domain) : [];
  return {
    overall: { mentioned: rate(ok.filter((a) => a.mentioned).length, ok.length), cited: rate(ok.filter((a) => a.cited).length, ok.length) },
    perEngine,
    competitors,
    sources: rank(sources),
    competitorMethod: byNames ? "names" : "domains",
    ...(misspelled.length > 0 ? { misspelledDomains: misspelled } : {}),
  };
}

// Own domain written wrongly ------------------------------------------------------------------------------------------

/** Edit distance with swaps of two neighbours counted once (optimal string alignment), stopping early above `max`. PURE. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i += 1) {
    const row: number[] = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      if (i === 0) {
        row.push(j);
        continue;
      }
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min((rows[i - 1]?.[j] ?? Infinity) + 1, (row[j - 1] ?? Infinity) + 1, (rows[i - 1]?.[j - 1] ?? Infinity) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, (rows[i - 2]?.[j - 2] ?? Infinity) + 1);
      row.push(d);
      if (d < best) best = d;
    }
    rows.push(row);
    if (i > 0 && best > max) return max + 1;
  }
  return rows[a.length]?.[b.length] ?? max + 1;
}

/** The name part of a site: "talmatter-tannenholzmoebel" of "www.talmatter-tannenholzmoebel.ch". */
const siteLabel = (domain: string) => siteOf(stripWww(domain.toLowerCase())).split(".")[0] ?? "";

/**
 * Web addresses in the answer TEXTS that look like the own domain written wrongly: the name part (at least 6 characters) is
 * 1 or 2 characters away from the own one ("talmatter-tannenholzmoebels.ch" for "talmatter-tannenholzmoebel.ch"). Never the
 * own domain, never an address found among the sources of any answer (then it exists), never the site of a provider the
 * answers recommend by name. Counted once per answer, most frequent first. PURE.
 */
export function misspelledDomains(answers: readonly Answer[], domain: string): { written: string; count: number; engines: Engine[] }[] {
  const ownHost = hostOf(domain);
  if (!ownHost) return [];
  const own = stripWww(ownHost);
  const ownName = siteLabel(own);
  if (ownName.length < 6) return [];
  const rules = ownRules(own);
  const ok = answers.filter((a) => a.status === "ok");
  const sourceSites = new Set<string>();
  const providerSites = new Set<string>();
  for (const a of answers) {
    for (const s of a.sources) sourceSites.add(siteOf(stripWww(s.domain.toLowerCase())));
    for (const p of a.providers ?? []) if (typeof p?.domain === "string" && p.domain !== "") providerSites.add(siteOf(p.domain.toLowerCase()));
  }
  const found = new Map<string, { count: number; engines: Set<Engine> }>();
  for (const a of ok) {
    for (const written of new Set(domainsInText(a.text ?? ""))) {
      if (isOwn(written, rules)) continue;
      const site = siteOf(written);
      if (sourceSites.has(site) || providerSites.has(site)) continue;
      const name = siteLabel(written);
      if (name.length < 6) continue;
      const distance = editDistance(name, ownName, 2);
      if (distance < 1 || distance > 2) continue;
      const entry = found.get(written) ?? { count: 0, engines: new Set<Engine>() };
      entry.count += 1;
      entry.engines.add(a.engine);
      found.set(written, entry);
    }
  }
  return [...found.entries()]
    .map(([written, e]) => ({ written, count: e.count, engines: ENGINES.filter((x) => e.engines.has(x)) }))
    .sort((a, b) => b.count - a.count || a.written.localeCompare(b.written));
}

// Product tiers ---------------------------------------------------------------------------------------------------------

/**
 * Words that name a plan or a feature of a product, not another product: "Asana Enterprise" is Asana, and so is "Jotform AI"
 * (a real typeform.com check counted "Jotform" 3 and "Jotform AI" 2 apart, so Jotform was missing from the list). "AI" and "KI"
 * at the end follow the same rules as the plan words.
 */
const TIER_WORDS: ReadonlySet<string> = new Set(["enterprise", "business", "pro", "premium", "plus", "free", "starter", "team", "teams", "basic", "standard", "professional", "essentials", "unlimited", "ai", "ki"]);
/** May follow a tier word: "Enterprise plan", "Business edition". */
const TIER_TAILS: ReadonlySet<string> = new Set(["plan", "plans", "edition", "tier"]);
/** A tier word after these is part of the name: "Skype for Business". */
const NOT_BEFORE_TIER: ReadonlySet<string> = new Set(["for", "für", "fur", "pour", "per", "de"]);
/** Products whose own name ends in a tier word (by name key). */
const TIER_EXCEPTIONS: ReadonlySet<string> = new Set(["microsoftteams"]);

const bareWord = (w: string) => w.toLowerCase().replace(/^[("'“‘]+|[)"'”’,.:;]+$/g, "");

/**
 * The name without trailing plan words: "Asana Enterprise" gives "Asana", "monday.com Enterprise plan" gives "monday.com",
 * "Jotform AI" gives "Jotform".
 * null when the name ends in none, is a single word, or is a product such as "Microsoft Teams". PURE.
 */
export function withoutTier(name: string): string | null {
  const trimmed = name.replace(/\s+/g, " ").trim();
  if (TIER_EXCEPTIONS.has(nameKey(trimmed))) return null;
  const words = trimmed.split(" ");
  let end = words.length;
  if (end >= 3 && TIER_TAILS.has(bareWord(words[end - 1] as string)) && TIER_WORDS.has(bareWord(words[end - 2] as string))) end -= 1;
  let stripped = false;
  while (end >= 2 && TIER_WORDS.has(bareWord(words[end - 1] as string))) {
    if (NOT_BEFORE_TIER.has(bareWord(words[end - 2] as string))) return null;
    end -= 1;
    stripped = true;
  }
  if (!stripped) return null;
  const rest = words.slice(0, end).join(" ").replace(/[\s,(–-]+$/, "").trim();
  return nameKey(rest).length >= 2 ? rest : null;
}

// Spellings of one provider -----------------------------------------------------------------------------------------------

/**
 * Words that say what kind of business or product a provider is, not which one: a name shares them with its competitors, so
 * they never make two names one ("Schreinerei", "Holzbau", "Möbel", "Software", "Forms"). Folded (question-words.ts, foldWord).
 * With TRADE_WORDS. A word ending in one of them from 5 letters on counts too ("Holzhandwerk", "Tannenholzmöbel").
 */
const GENERIC_NAME_WORDS: ReadonlySet<string> = new Set([
  ...TRADE_WORDS,
  "moebel", "holz", "handwerk", "manufaktur", "werkstatt", "werkstaette", "design", "studio", "gruppe", "group", "partner", "partners",
  "team", "teams", "online", "digital", "web", "app", "apps", "form", "forms", "builder", "software", "cloud", "tool", "tools", "service",
  "services", "solutions", "systems", "technologies", "tech", "labs", "media", "marketing", "consulting", "innenausbau", "kuechen",
  "kuechenbau", "bau", "holzbau", "zimmerei", "fenster", "treppen", "interior", "interiors", "furniture", "home", "haus", "shop",
  "store", "company", "international", "swiss", "schweiz", "suisse", "ai", "ki", "pro", "plus",
]);
const GENERIC_ENDINGS = [...GENERIC_NAME_WORDS].filter((w) => w.length >= 5);
/** Small words inside names: "Wydenmatt Schreinerei und Holzbau", "The Form Company". Folded. */
const SMALL_NAME_WORDS: ReadonlySet<string> = new Set(["und", "and", "et", "e", "y", "the", "der", "die", "das", "de", "des", "du", "la", "le", "les", "di", "del", "della", "von", "van", "of", "for", "fuer"]);
/** Legal forms inside names. Folded. */
const LEGAL_NAME_WORDS: ReadonlySet<string> = new Set(["ag", "gmbh", "kg", "og", "ohg", "ug", "ev", "sa", "sarl", "sas", "srl", "spa", "sl", "bv", "nv", "ab", "oy", "inc", "llc", "llp", "ltd", "limited", "plc", "corp", "co", "pty", "sagl", "gbr"]);

/** At least this many letters for the word two spellings must share. */
const SHARED_WORD_LETTERS = 5;

const isGenericNameWord = (word: string) => GENERIC_NAME_WORDS.has(word) || GENERIC_ENDINGS.some((ending) => word.length > ending.length && word.endsWith(ending));

/**
 * The words of a provider name as compared between spellings: folded, legal forms and small words left out, initials kept ("HL",
 * "B."), a name written as a web address by its name part ("wydenmatt-holz.ch" gives "wydenmatt", "holz"). PURE.
 */
export function providerNameWords(name: string): string[] {
  let text = name.trim();
  const host = /^(?:https?:\/\/)?(?:www\.)?([\p{L}\p{N}-]+)\.[a-z]{2,}(?:\/.*)?$/iu.exec(text);
  if (host) text = (host[1] ?? "").replace(/-/g, " ");
  const words = text
    .replace(/&/g, " und ")
    .split(/[^\p{L}\p{N}]+/u)
    .map(foldWord)
    .filter((w) => w !== "" && !SMALL_NAME_WORDS.has(w) && !LEGAL_NAME_WORDS.has(w));
  return [...new Set(words)];
}

/**
 * Two spellings of one provider? The words of the shorter are all words of the longer, and they share a word of at least 5
 * letters that is not a word of the trade ("Wydenmatt" in "Wydenmatt Schreinerei" and "Wydenmatt Schreinerei und Holzbau GmbH";
 * never "Schreinerei" alone, "Holzbau" or "Forms"). "HL Hubelmatter Holzhandwerk" and "HubelmatterRäume" are not: "HubelmatterRäume"
 * is not a word of the other. Whether their websites allow it is up to the caller. PURE.
 */
export function sameProviderNames(a: readonly string[], b: readonly string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (!short.every((w) => long.includes(w))) return false;
  return short.some((w) => w.length >= SHARED_WORD_LETTERS && /\p{L}/u.test(w) && !isGenericNameWord(w));
}

/** Shares a word of at least 5 letters that is not a word of the trade ("Brättlisberger" in "Brättlisberger AG" and "Brättlisberger/TALKÜCHE"). */
const sharesOwnWord = (a: readonly string[], b: readonly string[]) =>
  a.some((w) => w.length >= SHARED_WORD_LETTERS && /\p{L}/u.test(w) && !isGenericNameWord(w) && b.includes(w));

/**
 * The name part of a site, for comparing websites: hubspot.com and hubspot.de are one company's website in two countries,
 * braettlisberger.ch and brettcam.ch are two websites.
 */
const familyOf = (site: string) => siteOf(site).split(".")[0] ?? site;

/** The site of the name part of a site, as a name key: "datev" for datev.de. */
const siteNameKey = (site: string) => nameKey(siteOf(site).split(".")[0] ?? "");

const siteOfSource = (domain: string) => siteOf(stripWww(domain.toLowerCase()));

/**
 * The website an answer shows for a provider the name step gave none: the line of the answer that names it (and no other provider
 * of the answer) links that site, and a source of the answer on that site carries the name in its title ("Schreinerei Brättlisberger,
 * Wasen" with a link to brettcam.ch, source "bei der Schreinerei Brättlisberger - brettcams Webseite!"). Never a platform, the own
 * site, or the site of another provider whose name shares no word with this one. Only when exactly one site fits, otherwise null.
 * PURE.
 */
export function siteShownFor(
  name: string,
  answer: Pick<Answer, "text" | "sources" | "providers">,
  options: { isOwnDomain?: (d: string) => boolean; knownSites?: ReadonlyMap<string, readonly (readonly string[])[]> } = {},
): string | null {
  const words = providerNameWords(name);
  if (!words.some((w) => w.length >= SHARED_WORD_LETTERS && !isGenericNameWord(w))) return null;
  const own = options.isOwnDomain ?? (() => false);
  const key = nameKey(name);
  const others = (answer.providers ?? [])
    .map((p) => (typeof p?.name === "string" ? p.name.trim() : ""))
    .filter((other) => other !== "" && nameKey(other) !== key && !termInText(name, [other]) && !termInText(other, [name]));
  const linked = new Set<string>();
  for (const line of (answer.text ?? "").split(/\n+/)) {
    if (!termInText(line, [name]) || termInText(line, others)) continue;
    for (const d of domainsInText(line)) linked.add(siteOf(d));
  }
  const fits = new Set<string>();
  for (const s of answer.sources) {
    const site = siteOfSource(s.domain);
    if (!linked.has(site) || typeof s.title !== "string" || !termInText(s.title, [name])) continue;
    if (isPlatform(site) || own(site)) continue;
    const known = options.knownSites?.get(site);
    if (known && !known.some((k) => sharesOwnWord(words, k))) continue;
    fits.add(site);
  }
  return fits.size === 1 ? ([...fits][0] as string) : null;
}

/**
 * Providers by name across answers. Two entries are one provider when they have the same website (or the website of one company
 * in another country, hubspot.com and hubspot.de), when a name without a website has the key of names on exactly one website or
 * is exactly the name of exactly one site ("DATEV" and "DATEV Personal" on datev.de), or when their names share a key and neither
 * has a website. Case, spaces, legal forms and a written-out web address do not count. A name without a website gets the website
 * its own answer shows for it, when it shows one (siteShownFor). Each answer counts a provider once.
 * Two groups with different known websites are never one provider: not by a name they share ("Schreinerei Brättlisberger" for
 * the company in Wasen on brettcam.ch and for the Holzmanufaktur on braettlisberger.ch), not by a name without a website that fits
 * both (it stays on its own), not by the key of a saved result, not by spellings. The one exception: a website that says on its own
 * page whose it is ("TALKÜCHE® von Brättlisberger AG" on the site of kitchens named "Brättlisberger/TALKÜCHE") joins the group of that
 * company, when exactly one group has that name and it shares a word of its own with the provider's name.
 * A plan of a product counts for the product: "ClickUp Enterprise" is ClickUp and "Jotform AI" is Jotform when "ClickUp" or
 * "Jotform" is named on its own in some answer or the entry's site is clickup.com or jotform.com (withoutTier; "Microsoft Teams"
 * stays).
 * Spellings of one name join as well (sameProviderNames: "Wydenmatt Schreinerei", "Wydenmatt Schreinerei-Holzbau GmbH" and
 * "Wydenmatt Schreinerei und Holzbau GmbH"), never when the shorter name fits several providers that stay apart ("Hubelmatter"
 * alone, when "HL Hubelmatter Holzhandwerk" and "Hubelmatter Räume" are both named): longer names are joined first, so the shorter
 * one finds them already together when they are one.
 * The key of a saved result (Provider.key) keeps its grouping when the result is summarized again, unless it would join two
 * websites; then it joins nothing, and its name is shown only for a group that has all its entries.
 * The shown name is the best spelling (names.ts, bestSpelling: with capitals before all small, then the most used, ties keep the
 * first; the plain brand when one entry matches the domain), all-small names with capitals and legal forms ("Kerbwerk AG").
 * Every entry gets the shown name of its group as its key (`keys`, per answer and provider), so a count per question is the same
 * as in the list.
 */
function groupProviders(answers: readonly Answer[], isOwnDomain: (d: string) => boolean): { ranked: Ranked[]; keys: Map<string, string> } {
  const parent = new Map<string, string>();
  /** The website families of each group (by its root): at most one, except after a website named its owner. */
  const families = new Map<string, Set<string>>();
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root) ?? root;
    parent.set(x, root);
    return root;
  };
  const add = (x: string, family: string | null = null) => {
    if (!parent.has(x)) parent.set(x, x);
    if (family !== null) families.set(x, new Set([family]));
  };
  const familiesOf = (x: string) => families.get(find(x)) ?? new Set<string>();
  const compatible = (a: string, b: string) => new Set([...familiesOf(a), ...familiesOf(b)]).size <= 1;
  /** Joins two groups; never two with different websites, unless `force`. */
  const union = (a: string, b: string, force = false): boolean => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return true;
    if (!force && !compatible(ra, rb)) return false;
    const together = new Set([...familiesOf(ra), ...familiesOf(rb)]);
    parent.set(rb, ra);
    families.delete(rb);
    if (together.size > 0) families.set(ra, together);
    return true;
  };

  interface Seen {
    answer: number;
    /** Index of the provider in its answer. */
    provider: number;
    name: string;
    key: string;
    node: string;
    site: string | null;
    /** The key of a saved result (Provider.key), when there is one. */
    savedKey: string | null;
  }
  // Every name key that occurs on its own, to recognise "ClickUp" in "ClickUp Enterprise".
  const plainKeys = new Set<string>();
  for (const a of answers) for (const p of a.providers ?? []) if (typeof p?.name === "string") plainKeys.add(nameKey(p.name));
  const raw: Array<Omit<Seen, "node">> = [];
  answers.forEach((a, index) => {
    for (const [providerIndex, p] of (a.providers ?? []).entries()) {
      if (typeof p?.name !== "string") continue;
      let name = p.name.trim();
      let key = nameKey(name);
      if (key === "") continue;
      const site = typeof p.domain === "string" && p.domain !== "" ? siteOf(p.domain) : null;
      if (site && isOwnDomain(site)) continue;
      const base = withoutTier(name);
      if (base !== null) {
        const baseKey = nameKey(base);
        if (plainKeys.has(baseKey) || (site !== null && siteNameKey(site) === baseKey)) {
          name = base;
          key = baseKey;
        }
      }
      const savedKey = typeof p.key === "string" && p.key.trim() !== "" ? p.key.trim() : null;
      raw.push({ answer: index, provider: providerIndex, name, key, site, savedKey });
    }
  });

  // A name without a website gets the website its own answer shows for it.
  const knownSites = new Map<string, string[][]>();
  for (const s of raw) if (s.site) knownSites.set(s.site, [...(knownSites.get(s.site) ?? []), providerNameWords(s.name)]);
  const seen: Seen[] = raw.map((s) => {
    const site = s.site ?? siteShownFor(s.name, answers[s.answer] as Answer, { isOwnDomain, knownSites });
    const node = site ? `f:${familyOf(site)}` : `n:${s.key}`;
    add(node, site ? familyOf(site) : null);
    return { ...s, site, node };
  });

  // A name without a website joins the website whose names have its key or whose name it is, when exactly one fits.
  const familiesByKey = new Map<string, Set<string>>();
  for (const s of seen) {
    if (!s.site) continue;
    for (const key of [s.key, siteNameKey(s.site)]) familiesByKey.set(key, new Set([...(familiesByKey.get(key) ?? []), familyOf(s.site)]));
  }
  for (const node of new Set(seen.filter((s) => !s.site).map((s) => s.node))) {
    const fits = familiesByKey.get(node.slice(2)) ?? new Set<string>();
    if (fits.size === 1) union(`f:${[...fits][0]}`, node);
  }

  // A key from an earlier grouping (Provider.key, e.g. "Jotform" for "Jotform MCP") keeps that grouping when a saved result is
  // summarized again, so the list stays the same as when it was measured; never across two websites.
  // The saved key is a name too: it takes along the entries of that name ("Contoso Forms" for "Northwind Forms" saved under it).
  const bySavedKey = new Map<string, string[]>();
  for (const s of seen) if (s.savedKey) bySavedKey.set(nameKey(s.savedKey), [...(bySavedKey.get(nameKey(s.savedKey)) ?? []), s.node]);
  for (const s of seen) if (bySavedKey.has(s.key)) bySavedKey.get(s.key)?.push(s.node);
  for (const nodes of bySavedKey.values()) {
    const together = new Set(nodes.flatMap((n) => [...familiesOf(n)]));
    if (together.size > 1) continue;
    for (const n of nodes) union(nodes[0] as string, n);
  }

  joinSpellings(seen, find, union, compatible);
  joinOwners(seen, answers, find, union, isOwnDomain);

  const groups = new Map<string, Seen[]>();
  for (const s of seen) {
    const root = find(s.node);
    groups.set(root, [...(groups.get(root) ?? []), s]);
  }
  // A saved name is shown only for a group whose entries all carry it, and that has every entry with it.
  const savedRoots = new Map<string, Set<string>>();
  for (const s of seen) if (s.savedKey) savedRoots.set(s.savedKey, new Set([...(savedRoots.get(s.savedKey) ?? []), find(s.node)]));

  const ranked: Ranked[] = [];
  const keys = new Map<string, string>();
  for (const list of groups.values()) {
    const count = new Set(list.map((s) => s.answer)).size;
    const site = mostCommon(list.map((s) => s.site).filter((x): x is string => x !== null));
    const plain = site ? list.filter((s) => s.key === siteNameKey(site)) : [];
    // A saved result keeps the name it was shown under, when the group is still that one group; otherwise the best spelling
    const savedKeys = new Set(list.map((s) => s.savedKey).filter((x): x is string => x !== null));
    const only = savedKeys.size === 1 ? [...savedKeys][0] : null;
    const saved = only && savedRoots.get(only)?.size === 1 ? only : null;
    const name = saved ?? (bestSpelling((plain.length > 0 ? plain : list).map((s) => s.name)) || (list[0]?.name ?? ""));
    ranked.push(site ? { key: name, count, domain: site } : { key: name, count });
    for (const s of list) keys.set(`${s.answer}:${s.provider}`, name);
  }
  return { ranked: ranked.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)).slice(0, MAX_RANKED), keys };
}

/**
 * Joins the groups of spellings of one name (sameProviderNames). Groups whose longest spelling has the most words go first:
 * spellings that are one join before a shorter name looks for its group. A group joins only when its spellings fit exactly one
 * other group, and never two groups with different known websites.
 */
function joinSpellings(
  seen: ReadonlyArray<{ name: string; node: string }>,
  find: (x: string) => string,
  union: (a: string, b: string) => boolean,
  compatible: (a: string, b: string) => boolean,
): void {
  const words = new Map<string, string[][]>();
  for (const s of seen) {
    const list = words.get(s.node) ?? [];
    const w = providerNameWords(s.name);
    if (w.length > 0 && !list.some((x) => x.join(" ") === w.join(" "))) list.push(w);
    words.set(s.node, list);
  }
  const longest = (node: string) => Math.max(0, ...(words.get(node) ?? []).map((w) => w.length));
  const nodes = [...words.keys()].sort((a, b) => longest(b) - longest(a) || a.localeCompare(b));
  for (const node of nodes) {
    const mine = words.get(node) ?? [];
    const own = find(node);
    const targets = new Set<string>();
    for (const other of nodes) {
      if (find(other) === own) continue;
      // Only toward a spelling with at least as many words: the shorter name looks for its group, not the other way round.
      if (mine.some((a) => (words.get(other) ?? []).some((b) => a.length <= b.length && sameProviderNames(a, b)))) targets.add(find(other));
    }
    if (targets.size !== 1) continue;
    const target = [...targets][0] as string;
    if (compatible(target, own)) union(target, own);
  }
}

/** "<product> von <company>": a source title that says whose a website is. Markdown and ® do not matter. */
const namesOwner = (title: string, owner: string) => {
  const pattern = owner.trim().split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:by|from|of|von|vom|de|du|di|par|ein produkt von|a product of)\\s+${pattern}(?![\\p{L}\\p{N}])`, "iu").test(title);
};

/**
 * A website that says on its own page whose it is joins that company's group: the source title "Schweizer Küchen nach Mass |
 * TALKÜCHE® von Brättlisberger AG" on talkueche.ch puts "Brättlisberger/TALKÜCHE" (talkueche.ch) to "Brättlisberger AG"
 * (braettlisberger.ch).
 * Only when exactly one other group has a name the title names as the owner, and that name shares a word of its own (not of the
 * trade) with a name of the group of the website.
 */
function joinOwners(
  seen: ReadonlyArray<{ name: string; node: string; site: string | null }>,
  answers: readonly Answer[],
  find: (x: string) => string,
  union: (a: string, b: string, force?: boolean) => boolean,
  isOwnDomain: (d: string) => boolean,
): void {
  const titles = new Map<string, string[]>();
  for (const a of answers) {
    for (const s of a.sources) {
      const site = siteOfSource(s.domain);
      if (typeof s.title !== "string" || s.title.trim() === "" || isPlatform(site) || isOwnDomain(site)) continue;
      titles.set(familyOf(site), [...(titles.get(familyOf(site)) ?? []), s.title]);
    }
  }
  const namesOf = (root: string) => [...new Set(seen.filter((s) => find(s.node) === root).map((s) => s.name))];
  for (const family of new Set(seen.filter((s) => s.site).map((s) => familyOf(s.site as string)))) {
    const own = find(`f:${family}`);
    const ownWords = namesOf(own).map(providerNameWords);
    const owners = new Set<string>();
    for (const title of titles.get(family) ?? []) {
      for (const s of seen) {
        const root = find(s.node);
        if (root === own || !namesOwner(title, s.name)) continue;
        const words = providerNameWords(s.name);
        if (ownWords.some((w) => sharesOwnWord(w, words))) owners.add(root);
      }
    }
    if (owners.size === 1) union([...owners][0] as string, own, true);
  }
}

/** The key of every provider of every answer, in the order of the answers ("answer index:provider index"), by name or by site. */
function providerKeyMap(answers: readonly Answer[]): Map<string, string> {
  const ok = answers.map((a, i) => ({ a, i })).filter(({ a }) => a.status === "ok");
  const own = ownDomains(ok.map(({ a }) => a));
  const isOwnDomain = (d: string) => own.some((o) => sameSite(o, d));
  const byNames = ok.length > 0 && ok.every(({ a }) => Array.isArray(a.providers));
  const keys = new Map<string, string>();
  if (byNames) {
    const { keys: local } = groupProviders(
      ok.map(({ a }) => a),
      isOwnDomain,
    );
    for (const [k, v] of local) {
      const [answer, provider] = k.split(":").map(Number) as [number, number];
      keys.set(`${ok[answer]?.i}:${provider}`, v);
    }
    return keys;
  }
  // By web address: a provider with a site counts under that site, unless it is the own one.
  for (const { a, i } of ok) {
    (a.providers ?? []).forEach((p, j) => {
      if (typeof p?.domain === "string" && p.domain !== "" && !isOwnDomain(p.domain)) keys.set(`${i}:${j}`, siteOf(p.domain));
    });
  }
  return keys;
}

/**
 * The answers with every recommended provider carrying the key it is counted under in summary.competitors (Provider.key): a
 * count per question then agrees with the list ("Wydenmatt Schreinerei" and "Wydenmatt Schreinerei-Holzbau GmbH" both under
 * "Wydenmatt Schreinerei und Holzbau GmbH"). Providers the list does not count (the own site) get none. Answers without
 * providers stay as they are; nothing else changes. PURE.
 */
export function withProviderKeys(answers: readonly Answer[]): Answer[] {
  const keys = providerKeyMap(answers);
  return answers.map((a, i) => {
    if (!Array.isArray(a.providers)) return a;
    return {
      ...a,
      providers: a.providers.map((p, j) => {
        const { key: _old, ...rest } = p;
        const key = keys.get(`${i}:${j}`);
        return key === undefined ? rest : { ...rest, key };
      }),
    };
  });
}

/** The value that occurs most often; ties keep the one seen first. null for an empty list. */
function mostCommon(values: readonly string[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  let bestCount = 0;
  for (const [v, c] of counts) {
    if (c > bestCount) {
      best = v;
      bestCount = c;
    }
  }
  return best;
}
