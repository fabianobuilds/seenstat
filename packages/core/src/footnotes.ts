// Footnote numbers of Perplexity answers: which source "[3]" in the text means. PURE.
//
// Measured on 2026-12-02 (one real call, raw response kept in the tests): OpenRouter sends Perplexity's sources only as
// `annotations` (url_citation with title, start_index and end_index both 0), without `citations[]` and without
// `search_results[]`. The annotations are the search results in Perplexity's order. The text numbers them in one of two ways:
//
//   by position  "[10]" is the 10th annotation. The numbers come in any order and with gaps: "[10] … [1][4] … [7]".
//   renumbered   Perplexity numbers only the sources it cites, 1, 2, 3 … in the order of their first use, and the list
//                OpenRouter passes on is still in search order. "[1]" (Brunnhalder) was the 8th annotation, "[2]" (Gaukler) the
//                12th, "[5]" (Hubelmatter) the 1st. The position says nothing here.
//
// Numbers in any order or with a gap can only be positions. Numbers exactly 1, 2, 3 … in the order of first use can be either,
// and nothing in the response tells which. Then a number is given to a source only when the text in front of it names that
// source and no other: "Gerzbacher Schreinerei AG, Häusernmoos: … [4]" and gerzbacher-schreinerei.ch. A number without such a match,
// or with more than one, gets no source: a wrong link is worse than none.
//
// A name matches a source only through a word of its own in the address. "Google Forms … [1]" once went to a blog about survey
// tools whose address was only "form", because "form" started the word "Forms": now general parts like "form" or "schreinerei"
// never decide a match, and a part of its own must be a whole word of the text (a short ending aside), not the start of a longer
// one. The address written as one word counts too: "FuchsbergRäume GmbH … [1]" is fuchsberg-raeume.ch, also with the umlaut and
// without the hyphen (both cases measured 2026-12-02, in the tests with invented names).
//
// citations[] (the older form) is not handled here: when it comes, "[13]" is its 13th entry (openrouter.ts).

import { isPlatform } from "./analyze";
import { hostOf, siteOf, stripWww } from "./domain";
import { SMALL_WORDS, TRADE_WORDS } from "./question-words";

export interface FootnoteEntry {
  url: string;
  title?: string | null;
}

export interface Marker {
  /** The number in the brackets. */
  n: number;
  start: number;
  end: number;
  /** Stands alone: not directly next to another marker, as in "[1][4]". */
  alone: boolean;
}

const MARKER = /\[(\d{1,3})\]/g;

/** Every "[n]" in the text, with its place and whether it stands alone. PURE. */
export function citationMarkers(text: string): Marker[] {
  const found = [...text.matchAll(MARKER)].map((m) => ({ n: Number(m[1]), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  const between = (a: number, b: number) => /^[\s,;]*$/.test(text.slice(a, b));
  return found.map((m, i) => {
    const before = found[i - 1];
    const after = found[i + 1];
    const joined = (before !== undefined && between(before.end, m.start)) || (after !== undefined && between(m.end, after.start));
    return { ...m, alone: !joined };
  });
}

/** True when the numbers first appear exactly as 1, 2, 3 …: then they may be renumbered, not positions. PURE. */
export function numberedInOrder(markers: readonly Marker[]): boolean {
  const order: number[] = [];
  for (const m of markers) if (!order.includes(m.n)) order.push(m.n);
  return order.length > 0 && order.every((n, i) => n === i + 1);
}

// Names of a source ---------------------------------------------------------------------------------------------------

/** Lower case, umlauts as ae, oe, ue, ss, other accents removed: "Bärtholzer" and "baertholzer" meet. */
const fold = (text: string) =>
  text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "");

const wordsOf = (text: string) => fold(text).split(/[^a-z0-9]+/).filter((w) => w !== "");

/** Legal forms and fragments of addresses that say nothing about who it is ("formwerk-app.com" is Formwerk). */
const NOT_A_NAME = new Set([
  "ag", "gmbh", "sa", "sarl", "ltd", "inc", "llc", "kg", "ug", "se", "co", "www", "the", "und", "and",
  "app", "apps", "get", "try", "use", "my", "go", "hq", "web", "online", "site", "official",
]);

/**
 * Parts of web addresses and titles that say what a site is about, not who it is: "form" in form.example, "schreinerei" in
 * gerzbacher-schreinerei.ch. They never decide a match alone: "Google Forms" in the text does not name form.example, "eine
 * Schreinerei" names no carpenter. Folded. The kinds of business of the question rules (TRADE_WORDS) count as well.
 */
const GENERIC_PARTS: ReadonlySet<string> = new Set([
  // Products and topics
  "form", "forms", "formular", "formulare", "survey", "surveys", "umfrage", "umfragen", "quiz", "poll", "polls", "polling", "feedback",
  "holz", "moebel", "mobel", "massivholz", "tisch", "tische", "bett", "betten", "kueche", "kuechen", "design", "interior", "raum", "raeume",
  "haus", "home", "bau", "garten", "garden", "wood", "furniture", "kitchen",
  // The web and its sites
  "website", "shop", "store", "blog", "news", "magazin", "magazine", "info", "guide", "guides", "best", "top", "review", "reviews",
  "compare", "vergleich", "test", "tests", "ratgeber", "portal", "verzeichnis", "directory", "digital", "media", "tech", "software",
  "tool", "tools", "service", "solutions", "data", "cloud", "hub", "lab", "group", "gruppe", "team", "swiss", "schweiz", "suisse",
  "svizzera", "germany", "deutschland",
]);

const isGeneric = (word: string) => GENERIC_PARTS.has(word) || TRADE_WORDS.has(word);

/** The registrable label of a site: "www.gerzbacher-schreinerei.ch" gives "gerzbacher-schreinerei". */
const labelOf = (domain: string) => siteOf(stripWww(domain.toLowerCase())).split(".")[0] ?? "";

type SourceName = { parts: string[]; label: string } | { run: string[] };

/**
 * How a source is written as a name in the text. A company site: the parts of its label ("gerzbacher", "schreinerei"), at least
 * one of them its own (not a word like "form" or "schreinerei", GENERIC_PARTS); form.example has none and is never named by its
 * address.
 * A directory or portal page (local.ch, ofri.ch): the first part of its title when it is a name of at least two words with a word
 * of its own ("Schreinerei Bärtholzer GmbH" of "Schreinerei Bärtholzer GmbH - Rüegsauschachen"), as a run of words. null when
 * neither works.
 */
function nameOf(entry: FootnoteEntry): SourceName | null {
  const host = hostOf(entry.url);
  if (!host) return null;
  const domain = stripWww(host);
  if (!isPlatform(domain)) {
    const parts = labelOf(domain)
      .split("-")
      .map(fold)
      .filter((p) => p.length >= 3 && !NOT_A_NAME.has(p) && !/^\d+$/.test(p));
    return parts.some((p) => !isGeneric(p)) ? { parts, label: parts.join("") } : null;
  }
  const first = (entry.title ?? "").split(/\s[|\-–—·:]\s|:\s|,\s/)[0] ?? "";
  const run = wordsOf(first);
  const own = run.some((w) => w.length >= 3 && !isGeneric(w) && !NOT_A_NAME.has(w) && !SMALL_WORDS.has(w) && !/^\d+$/.test(w));
  return own && run.length >= 2 && run.join("").length >= 8 ? { run } : null;
}

/** Letters a word may carry after a name: "Gauklers", "Fuchsbergs", "Emmentaler". */
const NAME_ENDING = 3;

/**
 * A word of the text, or words of it written together, ARE this part: "fuchsbergraeume" for "FuchsbergRäume", "wohnstudiobodenacher"
 * for "Wohnstudio Bodenacher", with at most a short ending ("Gauklers"). Not the start of a longer word: "form" is not "formnx".
 */
function isPart(words: readonly string[], part: string): boolean {
  for (let i = 0; i < words.length; i += 1) {
    let joined = "";
    for (let j = i; j < Math.min(words.length, i + 4); j += 1) {
      joined += words[j];
      if (joined.startsWith(part) && joined.length - part.length <= NAME_ENDING) return true;
      if (!part.startsWith(joined)) break;
    }
  }
  return false;
}

/** A general part may also start a longer word: "holz" in "Holzbau" for wydenmatt-holz.ch. */
function startsPart(words: readonly string[], part: string): boolean {
  for (let i = 0; i < words.length; i += 1) {
    let joined = "";
    for (let j = i; j < Math.min(words.length, i + 4); j += 1) {
      joined += words[j];
      if (joined.startsWith(part)) return true;
      if (!part.startsWith(joined)) break;
    }
  }
  return false;
}

function hasRun(words: readonly string[], run: readonly string[]): boolean {
  for (let i = 0; i + run.length <= words.length; i += 1) if (run.every((w, k) => words[i + k] === w)) return true;
  return false;
}

/**
 * Does the text name this source? A company site: every part of its own of the label is a word of the text (or words written
 * together), and every general part is there too, at least as the start of a word; or the whole label is one word of the text
 * ("FuchsbergRäume" for fuchsberg-raeume.ch, "kesslerbach AG" for kesslerbachag.ch). A directory page: the name from its title as
 * a run of words. PURE.
 */
function names(words: readonly string[], name: SourceName): boolean {
  if ("run" in name) return hasRun(words, name.run);
  if (isPart(words, name.label)) return true;
  return name.parts.every((p) => (isGeneric(p) ? startsPart(words, p) : isPart(words, p)));
}

/** Positions (0-based) of the entries whose name the text names. PURE. */
export function entriesNamed(text: string, entries: readonly FootnoteEntry[]): number[] {
  const words = wordsOf(text);
  const out: number[] = [];
  entries.forEach((entry, i) => {
    const name = nameOf(entry);
    if (name && names(words, name)) out.push(i);
  });
  return out;
}

// Numbers --------------------------------------------------------------------------------------------------------------

/** The text a marker belongs to: from the start of its line, or from the marker before it on the same line. */
function segmentBefore(text: string, markers: readonly Marker[], index: number): string {
  const marker = markers[index] as Marker;
  const lineStart = text.lastIndexOf("\n", marker.start - 1) + 1;
  let from = lineStart;
  for (let i = index - 1; i >= 0; i -= 1) {
    const before = markers[i] as Marker;
    if (before.end <= lineStart) break;
    if (before.end <= marker.start && !/^[\s,;]*$/.test(text.slice(before.end, marker.start))) {
      from = Math.max(from, before.end);
      break;
    }
  }
  return text.slice(from, marker.start);
}

/**
 * The number each entry carries in the text, by entry position (undefined: none). `entries` are the sources in the order
 * OpenRouter sent them, repeats included. Positions when the numbers can only be positions; otherwise only numbers whose
 * text names exactly one entry, each entry at most one number. PURE.
 */
export function footnoteNumbers(text: string, entries: readonly FootnoteEntry[]): Array<number | undefined> {
  const out: Array<number | undefined> = entries.map(() => undefined);
  const markers = citationMarkers(text);
  if (markers.length === 0 || entries.length === 0) return out;
  if (!numberedInOrder(markers)) {
    entries.forEach((_, i) => (out[i] = i + 1));
    return out;
  }
  // Renumbered or not: only what the text says. Per number, the entries named before it where it stands alone; every such
  // place must name the same single entry.
  const claims = new Map<number, number>();
  const numbers = [...new Set(markers.map((m) => m.n))];
  for (const n of numbers) {
    let candidates: number[] | null = null;
    for (let i = 0; i < markers.length; i += 1) {
      const m = markers[i] as Marker;
      if (m.n !== n || !m.alone) continue;
      const named = entriesNamed(segmentBefore(text, markers, i), entries);
      if (named.length === 0) continue;
      const kept: number[] = candidates === null ? named : named.filter((e) => (candidates as number[]).includes(e));
      candidates = kept;
    }
    if (candidates !== null && candidates.length === 1) claims.set(n, candidates[0] as number);
  }
  // An entry claimed by two numbers stays without either.
  const byEntry = new Map<number, number[]>();
  for (const [n, e] of claims) byEntry.set(e, [...(byEntry.get(e) ?? []), n]);
  for (const [e, ns] of byEntry) if (ns.length === 1) out[e] = ns[0];
  return out;
}
