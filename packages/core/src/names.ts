// Provider NAMES from the answers.
//
// Counting only web addresses in the text misses every provider that answers name without one ("Asana", "ClickUp") and
// favours brands whose name is an address ("monday.com"). So after the answers ONE cheap call without web search reads the
// providers each answer recommends (up to NAMES_ANSWERS_PER_CALL answers per call), as JSON with a fixed schema. Only providers
// the answer recommends or suggests as a choice count: companies it only lists as entries of a directory, a source or an article
// ("on the directory you find A, B and C") are not recommended by it.
// Everything after that call is deterministic: names are normalised, a domain is kept only when the answer text or its sources
// show it, platforms, directories, media and the own brand are dropped.
//
// "mentioned" and "cited" do not change: they stay on the text and the sources (analyze.ts). Names decide who is recommended
// instead. When the call fails or the budget does not cover it, the count stays on the domains.
//
// Own products are no competitors. The call knows the checked company and marks the products, brands and services of that
// company ("VideoAsk (by Typeform)" in a check of typeform.com); the code keeps that mark only when an answer of the check shows
// it (the product and the company in one sentence, or a source of the product's site whose title names the company), and also
// marks on its own a product written as "<product> (by <company>)". A product marked in one answer is the company's in every
// answer. Own products leave the providers of every answer, and their websites leave providerDomains, so the place of the
// company in an answer does not count them either (run.ts, ownProductDomains).

import { domainsInText, isPlatform, PLATFORMS, TEXT_TLDS, termInText } from "./analyze";
import { hostOf, isOwn, sameSite, siteOf, stripWww, type HostRule } from "./domain";
import { cleanForPrompt, textLooksAbusive } from "./guard";
import { NAMES_MODEL, NAMES_PRICE_IN_USD, NAMES_PRICE_OUT_USD } from "./models";
import { fetchAnswer, OpenRouterUnclearError, withoutKey } from "./openrouter";
import type { Answer, Provider, Source } from "./types";

const SPECIAL = /[.*+?^${}()|[\]\\]/g;

/** Answers per call. 16 answers of a free check go in one call; bigger checks are split so the JSON stays short. */
export const NAMES_ANSWERS_PER_CALL = 20;
/** Characters of one answer text in the prompt. Answers are about 3'000 characters; the longest measured about 6'000. */
export const NAMES_TEXT_CHARS = 9000;
export const NAMES_SOURCES_PER_ANSWER = 12;
export const MAX_PROVIDERS_PER_ANSWER = 30;
export const NAMES_TIMEOUT_MS = 120_000;
const EPSILON = 1e-9;

// Names -------------------------------------------------------------------------------------------------------------

const LEGAL_FORMS: ReadonlySet<string> = new Set([
  "inc", "incorporated", "llc", "llp", "ltd", "limited", "plc", "corp", "corporation", "co", "company", "pty", "pte",
  "gmbh", "ag", "kg", "og", "ohg", "ug", "ev", "sa", "sarl", "sas", "srl", "spa", "sl", "bv", "nv", "ab", "oy", "oyj", "as", "asa",
  "aps", "se", "kft", "sro",
]);

const DOMAIN_LIKE = new RegExp(`^(?:https?:\\/\\/)?(?:www\\.)?[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:${TEXT_TLDS.join("|")})\\/?$`, "i");

/**
 * The key two spellings of one provider share: case, accents, spaces, punctuation and legal forms do not count, and a name
 * written as a web address is the name ("Monday.com" and "monday" are one provider). PURE.
 * "Asana, Inc." gives "asana", "Click Up" gives "clickup", "Brunn & Hofer AG" gives "brunnandhofer".
 */
export function nameKey(name: string): string {
  let n = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  if (DOMAIN_LIKE.test(n)) {
    const host = hostOf(n);
    if (host) n = siteOf(stripWww(host)).replace(/\.[^.]+$/, "").replace(/\.(?:co|com|org|net|ac|gov|edu|ltd|plc)$/, "");
  }
  n = n.replace(/&/g, " and ").replace(/^the\s+/, "");
  const tokens = n.split(/[^a-z0-9]+/).filter((t) => t !== "");
  for (;;) {
    if (tokens.length <= 1) break;
    const last = tokens[tokens.length - 1] as string;
    if (LEGAL_FORMS.has(last) || last === "and") {
      tokens.pop();
      continue;
    }
    // "S.A.", "S.r.l.": a run of single letters at the end.
    let start = tokens.length;
    while (start > 1 && (tokens[start - 1] as string).length === 1) start -= 1;
    if (tokens.length - start >= 2 && LEGAL_FORMS.has(tokens.slice(start).join(""))) {
      tokens.splice(start);
      continue;
    }
    break;
  }
  return tokens.join("");
}

// How a name is shown -------------------------------------------------------------------------------------------------

/** Legal forms in their usual spelling, by the form in lower case without dots and accents. */
const LEGAL_FORM_SPELLING: Readonly<Record<string, string>> = {
  ag: "AG", gmbh: "GmbH", sa: "SA", sarl: "Sàrl", sagl: "Sagl", ltd: "Ltd", inc: "Inc", llc: "LLC", llp: "LLP", plc: "PLC",
  kg: "KG", og: "OG", ohg: "OHG", ug: "UG", gbr: "GbR", ev: "e.V.", se: "SE", co: "Co", corp: "Corp", srl: "Srl", spa: "SpA",
  sas: "SAS", bv: "BV", nv: "NV", ab: "AB", oy: "Oy", aps: "ApS", as: "AS",
};
/** Small words that stay small inside a name: "Wydenmatt Schreinerei und Holzbau", "Skype for Business". */
const SMALL_IN_NAMES: ReadonlySet<string> = new Set([
  "und", "and", "et", "e", "y", "of", "for", "the", "de", "des", "du", "la", "le", "les", "di", "del", "della", "da", "von", "van",
  "der", "den", "die", "das", "im", "am", "an", "zum", "zur", "für", "fur", "in", "on", "at", "by",
]);

const plainForm = (word: string) => word.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\./g, "");
const hasCapital = (text: string) => /\p{Lu}/u.test(text);
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/**
 * Brackets that close: an open one is closed at the end, a closing one without an open one goes ("Holz & Art (Urs Beispiel" gives
 * "Holz & Art (Urs Beispiel)", "Kerbwerk)" gives "Kerbwerk"). PURE.
 */
export function balanceBrackets(text: string): string {
  const pairs: Record<string, string> = { ")": "(", "]": "[" };
  const open: string[] = [];
  let out = "";
  for (const ch of text) {
    if (ch === "(" || ch === "[") {
      open.push(ch);
      out += ch;
    } else if (ch === ")" || ch === "]") {
      if (open[open.length - 1] !== pairs[ch]) continue;
      open.pop();
      out += ch;
    } else out += ch;
  }
  out = out.trimEnd();
  for (const ch of open.reverse()) out += ch === "(" ? ")" : "]";
  return out.replace(/\(\s*\)|\[\s*\]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * A name fit to show: a name written all in small letters gets capitals at the start of its words and its legal form in the
 * usual spelling ("kerbwerk ag" gives "Kerbwerk AG", "holz-kumpel" gives "Holz-Kumpel"); a legal form in small letters at the end
 * of any name too ("Bärtholzer gmbh" gives "Bärtholzer GmbH"). A word with a digit stays as written ("n8n"), brackets close
 * (balanceBrackets). A name written as a web address ("monday.com") stays as it is. PURE.
 */
export function displayName(name: string): string {
  const trimmed = balanceBrackets(name.replace(/\s+/g, " ").trim());
  if (trimmed === "" || DOMAIN_LIKE.test(trimmed)) return trimmed;
  const words = trimmed.split(" ");
  // The legal forms at the end, in their usual spelling when written in small letters.
  for (let i = words.length - 1; i >= 1; i -= 1) {
    const word = words[i] as string;
    const spelling = LEGAL_FORM_SPELLING[plainForm(word)];
    if (!spelling) break;
    if (!hasCapital(word)) words[i] = spelling;
  }
  if (hasCapital(trimmed)) return words.join(" ");
  return words
    .map((word, i) => {
      if (LEGAL_FORM_SPELLING[plainForm(word)] && i > 0) return word;
      if (i > 0 && SMALL_IN_NAMES.has(word)) return word;
      // A word with a digit is written as its brand writes it: "n8n" stays, never "N8n".
      if (/\p{N}/u.test(word)) return word;
      // Two letters on their own are initials: "hl hubelmatter" gives "HL Hubelmatter".
      if (/^\p{L}{1,2}$/u.test(word) && !SMALL_IN_NAMES.has(word)) return word.toUpperCase();
      return word.split("-").map(capital).join("-");
    })
    .join(" ");
}

/**
 * The best way to show a provider from the spellings the answers used: spellings with a capital letter (or written as a web
 * address, "monday.com" is how that brand writes itself) before spellings all in small letters, then the one used most often
 * (ties keep the first seen), then made fit to show (displayName). PURE.
 */
export function bestSpelling(spellings: readonly string[]): string {
  const withCapitals = spellings.filter((s) => hasCapital(s) || DOMAIN_LIKE.test(s.trim()));
  const pool = withCapitals.length > 0 ? withCapitals : spellings;
  const counts = new Map<string, number>();
  for (const s of pool) counts.set(s, (counts.get(s) ?? 0) + 1);
  let best = pool[0] ?? "";
  let bestCount = 0;
  for (const [s, c] of counts) {
    if (c > bestCount) {
      best = s;
      bestCount = c;
    }
  }
  return displayName(best);
}

/** For matching a name against a domain label only: "Brunn & Hofer" and brunnundhofer.ch meet here. */
const looseKey = (key: string) => key.replace(/and|und|et/g, "");

/** The first label of a site, as a name key: "schreinerei-kuster.ch" gives "schreinereikuster". */
const labelKey = (domain: string) => nameKey(siteOf(domain).split(".")[0] ?? "");

export interface NameRules {
  /** Own hosts. */
  hostRules: readonly HostRule[];
  /** How the company is called in text. */
  brandTerms: readonly string[];
}

/** Is this provider the checked company itself? By own domain, by a brand term, or by the own domain label. */
export function isOwnProvider(name: string, domain: string | undefined, rules: NameRules): boolean {
  if (domain && isOwn(domain, rules.hostRules)) return true;
  const key = nameKey(name);
  if (key === "") return false;
  for (const rule of rules.hostRules) if (labelKey(rule.host) === key) return true;
  for (const term of rules.brandTerms) {
    const termKey = nameKey(term);
    if (termKey.length < 2) continue;
    if (termKey === key) return true;
    // "Basecamp 4" is Basecamp; "Acme" inside the brand "Acme Tools" is Acme.
    if (termInText(name, [term])) return true;
    if (key.length >= 4 && termInText(term, [name])) return true;
  }
  return false;
}

// Own products -----------------------------------------------------------------------------------------------------------

/** Pieces of an answer that one statement covers: lines, and sentences within them. */
const segments = (text: string) => text.split(/\n+|(?<=[.!?])\s+(?=\p{Lu}|\*|\[)/u).filter((s) => s.trim() !== "");

/** A name as a pattern for whole words, spaces as any spaces. */
const wordPattern = (name: string) => name.trim().split(/\s+/).map((part) => part.replace(SPECIAL, "\\$&")).join("\\s+");

/**
 * Does the answer write the product as one of the company's, in so many words: "VideoAsk (by Typeform)", "VideoAsk from
 * Typeform", "VideoAsk von Typeform", "Typeform's VideoAsk"? Markdown around the names does not matter. PURE.
 */
export function writtenAsOwnProduct(text: string, product: string, brandTerms: readonly string[]): boolean {
  const plain = text.replace(/[*_`]/g, "");
  if (product.trim() === "") return false;
  const p = wordPattern(product);
  for (const term of brandTerms) {
    if (term.trim().length < 2) continue;
    const b = wordPattern(term);
    const by = new RegExp(`(?<![\\p{L}\\p{N}])${p}\\s*[(,–-]?\\s*(?:by|from|von|de|di|par|made by|owned by|ein produkt von|a product of)\\s+${b}(?![\\p{L}\\p{N}])`, "iu");
    const owner = new RegExp(`(?<![\\p{L}\\p{N}])${b}['’]s\\s+${p}(?![\\p{L}\\p{N}])`, "iu");
    if (by.test(plain) || owner.test(plain)) return true;
  }
  return false;
}

/**
 * Does the answer show what the model said, that the product belongs to the checked company? The product and the company in
 * one sentence or line of the text, or a source on the product's site whose title names the company ("VideoAsk by Typeform").
 * A mark without such a sign is not taken: the model may not move a competitor out of the list on its own. PURE.
 */
export function showsOwnProduct(answer: Pick<Answer, "text" | "sources">, product: string, site: string | undefined, rules: NameRules): boolean {
  const terms = rules.brandTerms.filter((t) => nameKey(t).length >= 2);
  if (terms.length === 0 || product.trim() === "") return false;
  for (const segment of segments(answer.text ?? "")) {
    if (termInText(segment, [product]) && termInText(segment, terms)) return true;
  }
  if (!site) return false;
  return answer.sources.some((s) => sameSite(stripWww(s.domain.toLowerCase()), site) && typeof s.title === "string" && termInText(s.title, terms));
}

/** Own products found in a check: their name keys and websites. */
export interface OwnProducts {
  keys: Set<string>;
  sites: Set<string>;
  /** As first written, for the notes. */
  names: Provider[];
}

export const emptyOwnProducts = (): OwnProducts => ({ keys: new Set(), sites: new Set(), names: [] });

function addOwnProduct(found: OwnProducts, name: string, site: string | undefined): void {
  const key = nameKey(name);
  if (key.length < 2 || found.keys.has(key)) {
    if (site) found.sites.add(site);
    return;
  }
  found.keys.add(key);
  if (site) found.sites.add(site);
  found.names.push(site ? { name: displayName(name), domain: site } : { name: displayName(name) });
}

/** Is this provider one of the own products found? By name key or by site. */
export const isOwnProduct = (provider: Provider, found: OwnProducts): boolean =>
  found.keys.has(nameKey(provider.name)) || (provider.domain !== undefined && [...found.sites].some((site) => sameSite(site, provider.domain as string)));

function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // Quotes, markdown and punctuation around the name go; a closing bracket at the end only when nothing opened it: "Holz & Art
  // (Urs Beispiel)" keeps its bracket (cutting it left "Holz & Art (Urs Beispiel" on a result page).
  const strip = (text: string) => text.replace(/^[*_"'“”‘’`([]+|[*_"'“”‘’`.,;:!?]+$/g, "").trim();
  const name = strip(balanceBrackets(strip(value.replace(/\s+/g, " ").trim())));
  if (name.length < 2 || name.length > 80) return null;
  if (name.split(" ").length > 8) return null;
  // Names end up on a public result page: nothing coarse, no phone number, no e-mail address.
  if (textLooksAbusive(name)) return null;
  return name;
}

/**
 * The providers of one answer from what the model returned. A domain is kept only when the answer text or its sources show
 * that site; without one, a site whose name matches is taken from the text or sources ("Asana" and asana.com in the sources).
 * Platforms by name or domain, the own company and repeats drop out. PURE.
 */
export function cleanProviders(raw: ReadonlyArray<{ name?: unknown; domain?: unknown; own?: unknown }>, answer: Pick<Answer, "text" | "sources">, rules: NameRules, ownProducts?: OwnProducts): Provider[] {
  const known = [...domainsInText(answer.text ?? ""), ...answer.sources.map((s) => stripWww(s.domain.toLowerCase()))];
  const shown = (host: string) => known.some((d) => sameSite(d, host));
  const out: Provider[] = [];
  const keys = new Set<string>();
  const sites = new Set<string>();
  for (const item of raw) {
    if (out.length >= MAX_PROVIDERS_PER_ANSWER) break;
    const name = cleanName(item?.name);
    if (!name) continue;
    const key = nameKey(name);
    if (key.length < 2 || PLATFORMS.includes(key)) continue;

    let domain: string | undefined;
    for (const candidate of [item?.domain, DOMAIN_LIKE.test(name) ? name : null]) {
      if (typeof candidate !== "string" || candidate.trim() === "") continue;
      const host = hostOf(candidate.trim());
      if (host && shown(stripWww(host))) {
        domain = siteOf(stripWww(host));
        break;
      }
    }
    if (!domain) {
      const match = known.find((d) => !isPlatform(d) && looseKey(labelKey(d)) === looseKey(key));
      if (match) domain = siteOf(match);
    }
    if (domain && isPlatform(domain)) domain = undefined;
    if (isOwnProvider(name, domain, rules)) continue;
    // A product of the checked company: marked by the model and shown by the answer, or written as "<product> (by <company>)".
    const marked = item?.own === true && showsOwnProduct(answer, name, domain, rules);
    if (marked || writtenAsOwnProduct(answer.text ?? "", name, rules.brandTerms)) {
      if (ownProducts) addOwnProduct(ownProducts, name, domain);
      continue;
    }
    if (keys.has(key) || (domain && sites.has(domain))) continue;
    keys.add(key);
    if (domain) sites.add(domain);
    const written = displayName(name);
    out.push(domain ? { name: written, domain } : { name: written });
  }
  return out;
}

/** Providers by web address only, for an answer the name step did not cover: every site once, own excluded. PURE. */
export function providersFromDomains(answer: Pick<Answer, "providerDomains">, rules: NameRules): Provider[] {
  const out: Provider[] = [];
  const sites = new Set<string>();
  for (const d of answer.providerDomains) {
    if (isOwn(d, rules.hostRules)) continue;
    const site = siteOf(d);
    if (sites.has(site)) continue;
    sites.add(site);
    out.push({ name: d, domain: site });
  }
  return out;
}

// Prompt and parsing ----------------------------------------------------------------------------------------------

export interface NamesItem {
  id: number;
  question: string;
  text: string;
  sources: readonly Source[];
}

const inline = (text: string) => text.replace(/\s+/g, " ").trim();
/** Our own markers must not appear inside the text we wrap in them. */
const unwrap = (text: string) => text.replace(/<\/?(?:answer|text|question|sources)\b[^>]*>/gi, " ");

/** The checked company as the name step is told about it: its name and its domain. */
export interface CheckedCompany {
  name: string;
  domain: string;
}

/** The company from the rules: the first brand term and the first own host, cleaned for the prompt. null without a host. */
export function companyOf(rules: NameRules): CheckedCompany | null {
  const domain = rules.hostRules[0]?.host ?? "";
  if (domain === "") return null;
  const name = cleanForPrompt(rules.brandTerms.find((t) => t.trim() !== "") ?? domain, 80).replace(/"/g, "");
  return { name: name === "" ? domain : name, domain };
}

export function namesPrompt(items: readonly NamesItem[], company: CheckedCompany | null = null): string {
  const blocks = items.map((item) => {
    const text = item.text.length > NAMES_TEXT_CHARS ? `${item.text.slice(0, NAMES_TEXT_CHARS)} [...]` : item.text;
    const sources = item.sources
      .slice(0, NAMES_SOURCES_PER_ANSWER)
      .map((s) => `${s.domain}${s.title ? ` | ${unwrap(inline(s.title)).slice(0, 120)}` : ""}`)
      .join("\n");
    return [
      `<answer id="${item.id}">`,
      `<question>${unwrap(inline(item.question))}</question>`,
      "<text>",
      unwrap(text),
      "</text>",
      `<sources>\n${sources || "none"}\n</sources>`,
      "</answer>",
    ].join("\n");
  });
  return [
    "Below are answers that AI assistants gave to people looking for a provider. For EACH answer, list the providers the answer itself recommends or suggests as options the person could choose: companies, brands, products, apps, tools, shops, workshops, practices, agencies, services.",
    "",
    "Rules:",
    '- List ONLY providers the answer recommends or suggests as a possible choice. Do NOT list companies the answer only mentions as entries of a directory, a source, a list, a ranking or an article it cites, as examples of what such a site shows. For example, in "On a directory site you find Firma A, Firma B and Firma C. I would ask Firma D first; Firma E is also worth a look." list only Firma D and Firma E.',
    "- Do NOT list platforms, marketplaces, directories, review or comparison sites, search engines, social networks, AI assistants, media, magazines, blogs or other sources only cited for information (for example Google, Reddit, Wikipedia, YouTube, LinkedIn, G2, Capterra, Trustpilot, Yelp, Tripadvisor, Forbes, newspapers).",
    "- Do NOT list generic descriptions (\"a local carpenter\", \"freelancers\", \"spreadsheets\").",
    "- Write each name as the answer writes it, without legal form (Inc, LLC, Ltd, GmbH, AG, SA).",
    "- \"domain\": the provider's own website when the answer text or the listed sources show it (for example asana.com). Otherwise an empty string. Never guess a domain.",
    "- Each provider once per answer, in the order of first appearance. An empty list is fine.",
    ...(company
      ? [
          `- The answers were checked for the company "${company.name}" (${company.domain}). "own": true for a provider that is this company or one of its own products, brands or services, for example a product the answer writes as "<product> (by ${company.name})", or a product you know belongs to ${company.name}. "own": false for every other provider, also for a competitor the answer compares with ${company.name}.`,
        ]
      : ['- "own": false for every provider.']),
    "",
    'Return JSON only, with every id: {"answers": [{"id": 1, "providers": [{"name": "...", "domain": "...", "own": false}]}]}',
    "",
    ...blocks,
  ].join("\n");
}

/** Structured output: OpenRouter passes it on to providers that support it; the parser below copes without it. */
export const NAMES_RESPONSE_FORMAT: Record<string, unknown> = {
  type: "json_schema",
  json_schema: {
    name: "providers_per_answer",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["answers"],
      properties: {
        answers: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "providers"],
            properties: {
              id: { type: "integer" },
              providers: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["name", "domain", "own"],
                  properties: { name: { type: "string" }, domain: { type: "string" }, own: { type: "boolean" } },
                },
              },
            },
          },
        },
      },
    },
  },
};

export type RawProviders = Map<number, Array<{ name?: unknown; domain?: unknown; own?: unknown }>>;

/** Answer objects inside `"answers": [ ... ]`, each parsed alone: a reply cut off at the token limit keeps its complete ones. */
function answerObjects(text: string): unknown[] | null {
  const key = text.search(/"answers"\s*:\s*\[/);
  if (key < 0) return null;
  const objects: unknown[] = [];
  let i = text.indexOf("[", key) + 1;
  let depth = 0;
  let start = -1;
  let inString = false;
  for (; i < text.length; i += 1) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i += 1;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{") {
      if (depth === 0) start = i;
      depth += 1;
    } else if (c === "}") {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        try {
          objects.push(JSON.parse(text.slice(start, i + 1)));
        } catch {
          // A broken object is skipped; its answer stays unread.
        }
        start = -1;
      }
    } else if (c === "]" && depth === 0) break;
  }
  return objects;
}

/**
 * Providers per answer id from the JSON in the reply, also inside text or a code fence, and also from a reply that was cut
 * off (every complete answer object counts). null when nothing of that shape is in it.
 */
export function parseNames(text: string): RawProviders | null {
  const list = answerObjects(text);
  if (!list) return null;
  const out: RawProviders = new Map();
  for (const entry of list) {
    if (typeof entry !== "object" || entry === null) continue;
    const e = entry as { id?: unknown; providers?: unknown };
    const id = typeof e.id === "number" ? e.id : typeof e.id === "string" && /^\d+$/.test(e.id) ? Number(e.id) : NaN;
    if (!Number.isInteger(id) || !Array.isArray(e.providers)) continue;
    out.set(id, e.providers.filter((p): p is { name?: unknown; domain?: unknown; own?: unknown } => typeof p === "object" && p !== null));
  }
  return out.size > 0 || list.length === 0 ? out : null;
}

// Cost -------------------------------------------------------------------------------------------------------------

/** Output tokens allowed for one call: enough for about 25 providers per answer (comparison answers list many). */
export const namesMaxTokens = (answers: number) => Math.min(16000, 800 + 450 * answers);

/** Estimate of one call from the size of what is sent, with a margin of 1.5. Planning only: usage.cost is binding. */
export function estimateNamesCallUsd(items: readonly NamesItem[]): number {
  const chars = items.reduce((sum, i) => sum + Math.min(i.text.length, NAMES_TEXT_CHARS) + i.question.length + 90 * Math.min(i.sources.length, NAMES_SOURCES_PER_ANSWER) + 80, 1600);
  const tokensIn = chars / 3;
  const tokensOut = 200 + 250 * items.length;
  return Math.max(0.001, Math.round((tokensIn * NAMES_PRICE_IN_USD + tokensOut * NAMES_PRICE_OUT_USD) * 1.5 * 1e6) / 1e6);
}

/** Longest question in a prompt (run.ts refuses longer ones). */
const MAX_QUESTION_CHARS = 500;
/** Characters of one source line in the prompt: domain, separator and a title of at most 120 characters. */
const SOURCE_LINE_CHARS = 180;
/** Fixed part of the prompt (instructions) in characters. */
const PROMPT_CHARS = 1600;

/** Most a call over prompts of this many characters can cost: 2 characters per token with a margin, and the full output. */
const maxCallUsd = (chars: number, answers: number) => Math.round(((chars / 2) * NAMES_PRICE_IN_USD * 1.2 + namesMaxTokens(answers) * NAMES_PRICE_OUT_USD) * 1e6) / 1e6;

/** The most one names call over these items can cost, for the budget guard. */
export function namesCallMaxUsd(items: readonly NamesItem[]): number {
  const chars = items.reduce((sum, i) => sum + Math.min(i.text.length, NAMES_TEXT_CHARS) + i.question.length + SOURCE_LINE_CHARS * Math.min(i.sources.length, NAMES_SOURCES_PER_ANSWER) + 80, PROMPT_CHARS);
  return maxCallUsd(chars, items.length);
}

/**
 * What to keep free for reading the names of `answers` answers before they exist: every answer as long as the prompt takes
 * one, with a full list of sources. Never below what namesCallMaxUsd asks for the real answers.
 */
export function namesReserveUsd(answers: number): number {
  let total = 0;
  for (let start = 0; start < answers; start += NAMES_ANSWERS_PER_CALL) {
    const n = Math.min(NAMES_ANSWERS_PER_CALL, answers - start);
    total += maxCallUsd(PROMPT_CHARS + n * (NAMES_TEXT_CHARS + MAX_QUESTION_CHARS + SOURCE_LINE_CHARS * NAMES_SOURCES_PER_ANSWER + 80), n);
  }
  return Math.round(total * 1e6) / 1e6;
}

// The step ---------------------------------------------------------------------------------------------------------

export interface ReadNamesOptions {
  key: string;
  rules: NameRules;
  /** What this step may spend in USD. */
  budgetUsd: number;
  sandbox?: boolean;
  sandboxModel?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

export interface NamesOutcome {
  /** Providers per answer that was read, own products left out. Answers missing here were not covered. */
  providers: Map<Answer, Provider[]>;
  /** Products, brands and services of the checked company itself, found in the answers (with their site when known). */
  ownProducts: Provider[];
  /** The websites of those products, for the place of the company in each answer (ownProductDomains). */
  ownProductSites: string[];
  costUsd: number;
  calls: number;
  /** Why answers were not read, in plain words, or null when all were. */
  problem: string | null;
}

/** Reads the providers of the given (ok) answers by name. Never throws; a failed or unaffordable call leaves answers unread. */
export async function readProviderNames(answers: readonly Answer[], options: ReadNamesOptions): Promise<NamesOutcome> {
  const providers = new Map<Answer, Provider[]>();
  const own = emptyOwnProducts();
  const company = companyOf(options.rules);
  let costUsd = 0;
  let calls = 0;
  let problem: string | null = null;
  const withText = answers.filter((a) => a.status === "ok" && typeof a.text === "string" && a.text.trim() !== "");

  for (let start = 0; start < withText.length; start += NAMES_ANSWERS_PER_CALL) {
    if (options.signal?.aborted) {
      problem = "the check was cancelled";
      break;
    }
    const batch = withText.slice(start, start + NAMES_ANSWERS_PER_CALL);
    const items: NamesItem[] = batch.map((a, i) => ({ id: i + 1, question: a.question, text: a.text ?? "", sources: a.sources }));
    const estimate = options.sandbox ? 0 : estimateNamesCallUsd(items);
    // The guard counts the most the call can cost, not its estimate.
    const most = options.sandbox ? 0 : namesCallMaxUsd(items);
    if (costUsd + most > options.budgetUsd + EPSILON) {
      problem = "the budget did not cover reading the provider names";
      break;
    }
    calls += 1;
    try {
      const result = await fetchAnswer(
        { model: NAMES_MODEL, search: "none", prompt: namesPrompt(items, company), temperature: 0, maxTokens: namesMaxTokens(items.length), responseFormat: NAMES_RESPONSE_FORMAT },
        { key: options.key, sandbox: options.sandbox, sandboxModel: options.sandboxModel, fetch: options.fetch, signal: options.signal, timeoutMs: NAMES_TIMEOUT_MS },
      );
      if (result.status === "error") {
        costUsd += result.costUsd;
        problem = `reading the provider names failed (${result.message})`;
        break;
      }
      costUsd += result.costUsd ?? estimate;
      const parsed = parseNames(result.text);
      if (!parsed || parsed.size === 0) {
        problem = `reading the provider names failed (no usable JSON${result.finishReason === "length" ? ", the reply was cut off" : ""})`;
        break;
      }
      batch.forEach((answer, i) => {
        const raw = parsed.get(i + 1);
        if (raw) providers.set(answer, cleanProviders(raw, answer, options.rules, own));
      });
    } catch (error) {
      // Unclear: it may have been charged. Count the most it can cost, never send it again.
      if (error instanceof OpenRouterUnclearError) costUsd += most;
      problem = `reading the provider names failed (${withoutKey(error instanceof Error ? error.message : String(error), options.key)})`;
      break;
    }
  }
  if (!problem && providers.size < withText.length) problem = `the name step skipped ${withText.length - providers.size} answer${withText.length - providers.size === 1 ? "" : "s"}`;
  // A product found in one answer is the company's in every answer.
  if (own.keys.size > 0 || own.sites.size > 0) {
    for (const [answer, list] of providers) providers.set(answer, list.filter((p) => !isOwnProduct(p, own)));
  }
  return { providers, ownProducts: own.names, ownProductSites: [...own.sites], costUsd: Math.round(costUsd * 1e6) / 1e6, calls, problem };
}

/**
 * The provider domains of an answer without the websites of the company's own products, and the place of the company among
 * the rest: "VideoAsk (by Typeform)" before Typeform no longer puts Typeform second. The answer itself is not changed. PURE.
 */
export function ownProductDomains(answer: Pick<Answer, "providerDomains" | "position">, sites: readonly string[], hostRules: readonly HostRule[]): { providerDomains: string[]; position: number | null } {
  if (sites.length === 0) return { providerDomains: [...answer.providerDomains], position: answer.position };
  const isProduct = (d: string) => !isOwn(d, hostRules) && sites.some((site) => sameSite(site, d));
  const providerDomains = answer.providerDomains.filter((d) => !isProduct(d));
  const ownIndex = answer.providerDomains.findIndex((d) => isOwn(d, hostRules));
  if (answer.position === null || ownIndex < 0) return { providerDomains, position: answer.position };
  // The place counts every provider domain before the company; the products among them no longer count.
  const before = answer.providerDomains.slice(0, ownIndex).filter(isProduct).length;
  return { providerDomains, position: Math.max(1, answer.position - before) };
}
