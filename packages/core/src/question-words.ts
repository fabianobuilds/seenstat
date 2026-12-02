// Words in buyer questions. PURE. Two checks the drafted questions must pass besides the rules in suggest.ts:
//
//   No word of the company name. A question with a word of the name makes the AIs find the company by its name, not by what it
//   offers: the carpenter "Talmatter Tannenholzmöbel" got the question "… a four-poster bed of Talmatter Holz?" and all four of its
//   mentions came from that one question. A question is refused when one of its words is a word of the brand or of the domain
//   label, compared without case and with umlauts folded, also when one is the start of the other from 6 letters on
//   ("Tannenholz" and "Tannenholzmöbel") or both begin with the same 8 letters ("Tannenholztische"). Allowed: the town or region exactly as the place it is ("in Talmatt", not
//   "Talmatter Holz"), and words that only say what kind of business it is ("Schreinerei" in "Schreinerei Gaukler", "Café" in
//   "Café Sonnwendli"): every general question needs them, and every competitor carries them too.
//
//   No two questions with the same meaning. "massgefertigte Möbel" and "Möbel nach Mass" are one question. Two questions are too
//   similar when most of their content words match: question words, place, address and words found in most drafted questions
//   (the kind of business) left out, a word matching the start or end of a longer one ("Holzmöbel" and "Möbel"), and the usual
//   ways to say "made to measure" taken as one word.
//
//   Only words from the page. Every word of a question that names a need, a product, a customer group or an occasion must be in
//   the page text: Typeform was asked about "a teacher collecting feedback from students" although its homepage names neither
//   teachers nor students, and a carpenter about "a bench for the garden" for an oiled ash bench. Allowed without the page: question
//   words, small words, general words (recommend, best, company, provider, software, tool, service, small business), the place,
//   the kind of business and the country. Compared folded, also as the start of a word from 5 letters on ("Tisch" and "Tische"),
//   the end of a compound ("Möbel" in "Massivholzmöbel"), an inflection ("form" and "forms") and the ways to say "made to measure"
//   as one ("Möbel nach Mass" for a page that says "nach Kundenwunsch").
//
//   General only from the category. A question counts as general only when every such word comes from the category of the website:
//   its title, its description and its first h1 ("Form Builder" for typeform, "Massivholzmöbel" and "nach Kundenwunsch" for the
//   carpenter), and when it asks in plain words, not in the advertising words of the page ("AI-powered", "nach Kundenwunsch").

// Folding ---------------------------------------------------------------------------------------------------------------

/** Lower case, umlauts as ae, oe, ue, ß as ss, other accents removed: "Möbel" gives "moebel". PURE. */
export const foldWord = (word: string): string =>
  word
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "");

/** The same word with umlauts as plain vowels: a domain may write "Möbel" as "mobel". */
const plainVowels = (word: string): string => word.toLowerCase().replace(/ß/g, "ss").normalize("NFKD").replace(/[̀-ͯ]/g, "");

const formsOf = (word: string): string[] => [...new Set([foldWord(word), plainVowels(word)])];

/** The words of a text, as written (letters and digits). */
const rawWords = (text: string): string[] => text.split(/[^\p{L}\p{N}]+/u).filter((w) => w !== "");

// Words that never count ------------------------------------------------------------------------------------------------

/** Legal forms: not part of what a company is called in a question. */
const LEGAL_FORMS: ReadonlySet<string> = new Set([
  "ag", "gmbh", "kg", "og", "ohg", "ug", "ev", "sa", "sarl", "sas", "srl", "spa", "sl", "bv", "nv", "ab", "oy", "as", "aps", "se",
  "inc", "llc", "llp", "ltd", "limited", "plc", "corp", "co", "pty", "kft", "sro", "sagl", "snc", "gbr",
]);

/** Small words of names and questions ("und", "the", "de", "im") in German, English, French, Italian, Spanish and Dutch. */
export const SMALL_WORDS: ReadonlySet<string> = new Set([
  "und", "oder", "der", "die", "das", "den", "dem", "des", "von", "vom", "zum", "zur", "zu", "im", "am", "an", "in", "bei", "fuer",
  "mit", "aus", "auf", "nach", "ein", "eine", "einen", "einem", "einer", "eines",
  "and", "or", "the", "of", "for", "with", "from", "by", "at", "on", "to", "a", "an",
  "et", "ou", "le", "la", "les", "de", "du", "des", "au", "aux", "en", "pour", "avec", "un", "une",
  "e", "il", "lo", "gli", "di", "del", "della", "dei", "da", "per", "con", "uno",
  "y", "el", "los", "las", "con", "para", "por",
  "en", "het", "een", "van", "voor", "met",
]);

/**
 * Words that only say what kind of business or software it is. Allowed in questions although they are in the name: "Welche
 * Schreinerei im Emmental …" for "Schreinerei Gaukler", "web analytics" for "Lindberg Analytics". Folded. A product or material
 * ("Möbel", "Tannenholz", "Bett") is never on it.
 */
export const TRADE_WORDS: ReadonlySet<string> = new Set([
  // German
  "schreinerei", "schreiner", "tischlerei", "tischler", "zimmerei", "malerei", "maler", "gipserei", "gipser", "spenglerei",
  "spengler", "schlosserei", "schlosser", "metallbau", "holzbau", "dachdecker", "dachdeckerei", "sanitaer", "elektriker",
  "gaertnerei", "gaertner", "gartenbau", "baeckerei", "baecker", "konditorei", "metzgerei", "metzger", "coiffeur", "friseur",
  "salon", "praxis", "zahnarzt", "zahnarztpraxis", "arztpraxis", "physiotherapie", "apotheke", "optiker", "restaurant",
  "gasthaus", "gasthof", "cafe", "bar", "hotel", "pension", "treuhand", "steuerberatung", "kanzlei", "anwalt", "rechtsanwalt",
  "notariat", "agentur", "werbeagentur", "studio", "atelier", "werkstatt", "garage", "autohaus", "carrosserie", "karosserie",
  "fahrschule", "reinigung", "umzug", "umzuege", "transporte", "bauunternehmung", "architektur", "architekten", "immobilien",
  "versicherung", "beratung", "fotografie", "druckerei", "buchhandlung", "floristik", "moebelhaus",
  // English
  "carpentry", "carpenter", "carpenters", "joinery", "joiner", "woodworking", "plumbing", "plumber", "plumbers", "electrician",
  "electricians", "roofing", "roofer", "painter", "painters", "bakery", "butcher", "coffee", "pub", "inn", "barber", "agency",
  "consulting", "consultants", "law", "lawyers", "legal", "attorneys", "accounting", "accountants", "dental", "dentist", "dentistry",
  "clinic", "physio", "physiotherapy", "pharmacy", "optician", "motors", "cleaning", "movers", "removals", "construction",
  "builders", "landscaping", "gardening", "florist", "photography", "software", "labs", "solutions", "services",
  // Kinds of software, often part of the name ("Lindberg Analytics"): a question about web analytics may use the word.
  "analytics", "form", "forms", "survey", "surveys", "crm", "erp", "calendar", "scheduling", "booking", "invoicing", "payroll",
  "hosting", "chatbot", "newsletter", "email", "seo",
  // French
  "menuiserie", "menuisier", "ebenisterie", "ebeniste", "boulangerie", "boucherie", "cabinet", "agence", "coiffure", "pharmacie",
  "fiduciaire", "avocat", "avocats", "architecte", "architectes", "peinture", "plomberie", "sanitaire", "toiture", "charpente",
  "charpentier", "traiteur",
  // Italian
  "falegnameria", "falegname", "panetteria", "macelleria", "ristorante", "pizzeria", "albergo", "agenzia", "farmacia",
  "fiduciaria", "officina", "carrozzeria",
]);

// Words of the company name ---------------------------------------------------------------------------------------------

export interface NameWord {
  /** As written in the brand (or the domain label when only there), for the prompt. */
  shown: string;
  forms: string[];
}

/**
 * The words of the company name that a question may not use: every word of the brand terms and of the domain label, without
 * legal forms, small words, words of fewer than 3 letters, numbers and words that only say the kind of business. PURE.
 */
export function nameWords(terms: readonly string[], domainLabel: string): NameWord[] {
  const out: NameWord[] = [];
  const seen = new Set<string>();
  const words = [...terms.flatMap(rawWords), ...domainLabel.split("-").filter((w) => w !== "")];
  for (const word of words) {
    const key = foldWord(word);
    if (key.length < 3 || /^\d+$/.test(key) || seen.has(key)) continue;
    if (LEGAL_FORMS.has(key) || SMALL_WORDS.has(key) || TRADE_WORDS.has(key)) continue;
    seen.add(key);
    out.push({ shown: word, forms: formsOf(word) });
  }
  return out;
}

/** The words of the place names, folded: "3550 Langnau im Emmental" gives "langnau", "emmental". PURE. */
export function placeWords(places: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const place of places) {
    for (const word of rawWords(place.replace(/^\d{4,5}\s+/, ""))) {
      const key = foldWord(word);
      if (key.length >= 3 && !/^\d+$/.test(key) && !SMALL_WORDS.has(key)) out.add(key);
    }
  }
  return out;
}

/** Letters at the start that two words of a compound share when they are the same word of the name ("Tannenholz…"). */
const SHARED_START = 8;

/**
 * Equal, one the start of the other from 6 letters on ("Tannenholz" and "Tannenholzmöbel"), or both beginning with the same 8
 * letters ("Tannenholztische" and "Tannenholzmöbel": the name's "Tannenholz" in another compound).
 */
function sameStart(a: readonly string[], b: readonly string[]): boolean {
  for (const x of a) {
    for (const y of b) {
      if (x === y) return true;
      const [short, long] = x.length <= y.length ? [x, y] : [y, x];
      if (short.length >= 6 && long.startsWith(short)) return true;
      if (short.length >= SHARED_START && long.startsWith(short.slice(0, SHARED_START))) return true;
    }
  }
  return false;
}

/** The word of the company name the question uses, as written in the name, or null. A place word on its own is allowed. PURE. */
export function usesNameWord(question: string, words: readonly NameWord[], places: ReadonlySet<string> = new Set()): string | null {
  if (words.length === 0) return null;
  for (const raw of rawWords(question)) {
    if (places.has(foldWord(raw))) continue;
    const forms = formsOf(raw);
    const hit = words.find((w) => sameStart(forms, w.forms));
    if (hit) return hit.shown;
  }
  return null;
}

// Same meaning ----------------------------------------------------------------------------------------------------------

/** Words of questions that carry no need: question words, address, "recommend", "best", common verbs and fillers. Folded. */
const QUESTION_WORDS: ReadonlySet<string> = new Set([
  // German
  "welche", "welchen", "welcher", "welches", "wer", "wen", "wem", "wo", "wie", "was", "wann", "warum", "du", "dir", "dich", "mir",
  "mich", "ich", "mein", "meine", "meinen", "meinem", "meiner", "unser", "unsere", "unseren", "wir", "uns", "man", "ist", "sind",
  "gibt", "es", "empfiehlst", "empfehlen", "empfehle", "empfehlenswert", "wuerdest", "kannst", "koenntest", "beste", "besten",
  "bester", "bestes", "gut", "gute", "guten", "guter", "gutes", "top", "sehr", "auch", "fuer", "ueber", "unter", "um", "als",
  "wenn", "dass", "soll", "sollte", "moechte", "will", "brauche", "suche", "finde", "finden", "baut", "bauen", "fertigt",
  "fertigen", "macht", "machen", "anbieter", "firma", "betrieb", "unternehmen", "region", "naehe", "umgebung", "hier", "eher",
  // English
  "which", "what", "who", "whom", "where", "how", "when", "why", "would", "you", "your", "recommend", "recommended", "suggest",
  "best", "good", "great", "top", "this", "that", "these", "those", "are", "is", "can", "could", "should", "want", "wants",
  "need", "needs", "looking", "find", "help", "my", "our", "me", "someone", "some", "any", "one", "near", "about", "into", "has",
  "have", "does", "do", "provider", "providers", "company", "companies", "option", "options", "there",
  // French, Italian, Spanish, Dutch
  "quel", "quelle", "quels", "quelles", "qui", "ou", "tu", "te", "me", "conseilles", "recommandes", "recommander", "meilleur",
  "meilleure", "meilleurs", "quale", "quali", "chi", "dove", "consigli", "consiglieresti", "migliore", "migliori", "cual", "cuales",
  "quien", "donde", "recomiendas", "mejor", "mejores", "welke", "waar", "raad", "aan", "je",
]);

/** The usual ways to say "made to measure", as one word: "massgefertigte Möbel" and "Möbel nach Mass" mean the same. */
const MEASURE = "madetomeasure";
const phrase = (body: string) => new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "giu");
const MADE_TO_MEASURE: readonly RegExp[] = [
  phrase("nach\\s+ma(?:ss|ß)"),
  phrase("(?:nach|auf)\\s+(?:kunden)?w(?:ue|ü|u)nsch(?:e|en)?"),
  phrase("made[\\s-]+to[\\s-]+(?:measure|order)"),
  phrase("custom[\\s-]+made"),
  phrase("tailor[\\s-]+made"),
  phrase("sur[\\s-]+mesure"),
  phrase("su\\s+misura"),
  phrase("a\\s+medida"),
  phrase("op\\s+maat"),
];
/** Single words for it: "massgefertigt", "Massanfertigung", "individuelle", "Kundenwunsch", "custom", "bespoke". */
const MADE_TO_MEASURE_WORD = /^(?:ma(?:ss|ß)(?:gefertigt|anfertigung|geschneidert|arbeit)\p{L}*|individuell\p{L}*|kundenw(?:ue|ü|u)nsch\p{L}*|custom|customi[sz]ed|bespoke|tailored)$/iu;
/** "Massmöbel" is made-to-measure furniture: both words. */
const MEASURE_COMPOUND = /^ma(?:ss|ß)(m(?:ö|oe)bel\p{L}*)$/iu;

/** Content words of a question: folded, at least 3 letters, without question words, small words and place words. PURE. */
export function contentWords(question: string, places: ReadonlySet<string> = new Set()): string[] {
  let text = question;
  for (const pattern of MADE_TO_MEASURE) text = text.replace(pattern, ` ${MEASURE} `);
  const out: string[] = [];
  for (const raw of rawWords(text)) {
    const compound = MEASURE_COMPOUND.exec(raw);
    const parts = MADE_TO_MEASURE_WORD.test(raw) ? [MEASURE] : compound ? [MEASURE, foldWord(compound[1] ?? "")] : [foldWord(raw)];
    for (const word of parts) {
      if (word.length < 3 || /^\d+$/.test(word) || SMALL_WORDS.has(word) || QUESTION_WORDS.has(word)) continue;
      // The place, also with an ending ("Emmentaler" for Emmental).
      if ([...places].some((p) => word === p || (word.startsWith(p) && word.length - p.length <= 3))) continue;
      if (!out.includes(word)) out.push(word);
    }
  }
  return out;
}

/** Equal, or one the start or end of the other from 5 letters on: "holzmoebel" and "moebel", "schreiner" and "schreinerei". */
export function wordsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 5 && (long.startsWith(short) || long.endsWith(short));
}

/** At this share of matching content words (both questions together), two questions mean the same. */
export const SIMILAR_SHARE = 0.7;

/**
 * Share of the content words of both questions that have a match in the other: 1 for the same words, 0 for none. Two
 * questions without any content word (only the kind of business and the place) mean the same: 1. PURE.
 */
export function overlap(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const hits = a.filter((x) => b.some((y) => wordsMatch(x, y))).length + b.filter((y) => a.some((x) => wordsMatch(x, y))).length;
  return hits / (a.length + b.length);
}

/**
 * A test for "same meaning" within one set of drafted questions. Words found in more than half of them (the kind of business:
 * "Schreinerei", "to-do list app") are left out when there are at least 4, they say nothing about the need, and so are general
 * words and the country: "Which online form builder would you recommend?" and "… for a small business?" are one question. PURE.
 */
export function similarityTest(pool: readonly string[], places: readonly string[] = []): (a: string, b: string) => boolean {
  const placeSet = placeWords(places);
  const words = new Map(pool.map((q) => [q, contentWords(q, placeSet).filter((w) => !generalWord(w))]));
  const all = [...new Set([...words.values()].flat())];
  const field = pool.length >= 4 ? all.filter((w) => [...words.values()].filter((list) => list.some((x) => wordsMatch(x, w))).length > pool.length / 2) : [];
  const need = (q: string) => (words.get(q) ?? contentWords(q, placeSet).filter((w) => !generalWord(w))).filter((w) => !field.some((f) => wordsMatch(f, w)));
  return (a, b) => a.toLowerCase() === b.toLowerCase() || overlap(need(a), need(b)) >= SIMILAR_SHARE;
}

// Only words from the page ---------------------------------------------------------------------------------------------------

/**
 * General words a question may use without the page: what is asked for (software, tool, service, company), sizes of customers
 * (a small business, a team), verbs of choosing and making, and words of quality. Folded. With QUESTION_WORDS and SMALL_WORDS.
 */
export const GENERAL_WORDS: ReadonlySet<string> = new Set([
  // English
  "software", "tool", "tools", "app", "apps", "application", "applications", "platform", "platforms", "service", "services", "solution",
  "solutions", "system", "systems", "program", "programs", "online", "small", "smaller", "medium", "large", "larger", "big", "sized",
  "size", "local", "nearby", "around", "area", "city", "town", "business", "businesses", "firm", "firms", "team", "teams", "use",
  "using", "used", "create", "creating", "build", "building", "make", "making", "run", "running", "get", "getting", "start",
  "starting", "manage", "managing", "collect", "collecting", "handle", "handling", "choose", "choosing", "buy", "buying", "order",
  "ordering", "hire", "hiring", "work", "working", "works", "easy", "simple", "reliable", "trusted", "trustworthy", "experienced",
  "popular", "quality", "professional", "available", "worth", "known", "well", "like", "something", "anything", "thing", "things",
  "kind", "type", "types", "way", "also", "other", "others", "more", "most", "really", "very", "much", "many", "every", "each",
  "people", "person", "recommendation", "recommendations", "suggestion", "suggestions", "today", "currently",
  "without", "during", "within", "while", "between", "before", "after", "than", "then", "just", "only", "even", "still", "both",
  "either", "such", "same", "own", "all", "out", "over", "under", "through", "across", "per", "via", "not", "who", "whose", "them",
  "they", "their", "its", "been", "being", "was", "were", "will", "may", "might", "must", "should", "let", "lets", "able",
  "suit", "fit", "offer", "provide", "give", "choice", "pick", "go", "say", "think", "know", "come", "show", "bring", "keep", "see",
  "look", "tell", "mine", "yours", "ours", "web", "internet",
  // What a piece of software is called besides "tool" and "app": a "form builder" is form software, a "workspace" a platform.
  "builder", "builders", "maker", "makers", "workspace", "workspaces", "whole", "entire",
  // German
  "anwendung", "anwendungen", "plattform", "dienst", "dienste", "dienstleister", "dienstleistung", "dienstleistungen", "angebot",
  "angebote", "loesung", "loesungen", "programm", "kleine", "kleinen", "kleiner", "kleines", "klein", "grosse", "grossen", "grosser",
  "grosses", "mittlere", "mittleren", "lokal", "lokale", "lokalen", "firmen", "betriebe", "kmu", "nutzen", "verwenden", "erstellen",
  "herstellen", "anfertigen", "kaufen", "bestellen", "beauftragen", "waehlen", "kennst", "kennen", "raetst", "zuverlaessig",
  "zuverlaessige", "zuverlaessigen", "erfahren", "erfahrene", "erfahrenen", "beliebt", "beliebte", "beliebten", "hochwertig",
  "hochwertige", "hochwertigen", "lassen", "wuerde", "jemanden", "jemand", "etwas", "gegend", "stadt", "ort", "heute",
  "ohne", "waehrend", "zwischen", "vor", "bis", "seit", "durch", "gegen", "wegen", "ganz", "ganze", "ganzen", "eigene", "eigenen",
  "eigener", "eigenes", "nur", "noch", "schon", "sowie", "sowohl", "sich", "nicht", "kein", "keine", "keinen", "viel", "viele",
  "vielen", "mehr", "alle", "allen", "jeder", "jede", "jedes", "jeden", "dein", "deine", "deinen", "diese", "diesen", "dieser",
  "dieses", "welche", "dafuer", "damit", "darf", "kann", "koennen", "hat", "haben", "wird", "werden", "selbst", "brauchst",
  "brauchen", "benoetige", "benoetigst", "benoetigen", "suchst", "moechtest", "willst",
  // French, Italian, Spanish, Dutch
  "logiciel", "outil", "outils", "entreprise", "entreprises", "petite", "petites", "petit", "petits", "strumento", "azienda",
  "aziende", "piccola", "piccole", "herramienta", "empresa", "empresas", "pequena", "bedrijf", "bedrijven", "kleine",
]);

/** Countries and their adjectives in the languages of the questions, folded: "in der Schweiz", "a Swiss company". */
export const COUNTRY_WORDS: ReadonlySet<string> = new Set([
  "switzerland", "swiss", "schweiz", "schweizer", "schweizerische", "schweizerischen", "suisse", "svizzera", "svizzero",
  "germany", "german", "deutschland", "deutsche", "deutschen", "deutscher", "allemagne", "germania", "austria", "austrian",
  "oesterreich", "oesterreichische", "oesterreichischen", "autriche", "liechtenstein", "france", "french", "frankreich",
  "francaise", "italy", "italian", "italien", "italia", "italiana", "spain", "spanish", "spanien", "espana", "netherlands", "dutch",
  "niederlande", "nederland", "belgium", "belgien", "belgique", "usa", "america", "american", "united", "states", "kingdom",
  "britain", "british", "england", "ireland", "irish", "canada", "canadian", "australia", "australian", "europe", "european",
  "europa", "europaeische", "europaeischen",
]);

/** The words of a text as compared with a question: folded, at least 3 letters, made to measure as one word. PURE. */
export function textWords(text: string): Set<string> {
  let t = text;
  for (const pattern of MADE_TO_MEASURE) t = t.replace(pattern, ` ${MEASURE} `);
  const out = new Set<string>();
  for (const raw of rawWords(t)) {
    const compound = MEASURE_COMPOUND.exec(raw);
    const parts = MADE_TO_MEASURE_WORD.test(raw) ? [MEASURE] : compound ? [MEASURE, foldWord(compound[1] ?? "")] : [foldWord(raw)];
    for (const word of parts) if (word.length >= 3 && !/^\d+$/.test(word)) out.add(word);
  }
  return out;
}

/** Endings of one word in another form: "form" and "forms", "Tisch" and "Tische", "Bett" and "Betten", "Frühstück" and "frühstückt". */
const INFLECTION = /^(?:s|es|e|n|en|er|ern|t|st)$/;
/** Endings taken off to compare two forms of a word ("generates" and "generated", "studies" and "study"), longest first. */
const ENDINGS = ["ings", "ing", "ies", "ied", "ers", "er", "es", "ed", "en", "e", "s", "n", "y"] as const;
/** The word without one ending, keeping at least 4 letters. */
const stemOf = (word: string): string => {
  for (const ending of ENDINGS) if (word.endsWith(ending) && word.length - ending.length >= 4) return word.slice(0, -ending.length);
  return word;
};

/**
 * Does the word of a question match this word of a page? Equal; one form of the other ("forms", "Tische", "studies" and "study",
 * "generates" and "generated");
 * the question word from 5 letters on the start of the page word ("Balkenbett" in "Balkenbetten") or, also in another form,
 * the end of a compound ("Möbel" and "Möbeln" in "Massivholzmöbel"). Not a question word that adds to a page word: "Gartenbank"
 * is not "Bank". PURE.
 */
export function wordMatchesPage(word: string, pageWord: string): boolean {
  if (word === pageWord) return true;
  if (word.length >= 5 && (pageWord.startsWith(word) || pageWord.endsWith(word))) return true;
  // A form of the word as the end of a compound: "Möbeln" and "Massivholzmöbel", "Möbel" and "Massivholzmöbels".
  const stem = stemOf(word);
  if (stem.length >= 5 && (pageWord.endsWith(stem) || stemOf(pageWord).endsWith(stem))) return true;
  // Forms of one word, also with the umlaut of a plural ("Bank" and "Bänke", folded "baenke").
  for (const [a, b] of [[word, pageWord], [plainUmlauts(word), plainUmlauts(pageWord)]] as const) {
    if (stemOf(a) === stemOf(b)) return true;
    const [short, long] = a.length <= b.length ? [a, b] : [b, a];
    if (long.startsWith(short) && INFLECTION.test(long.slice(short.length))) return true;
  }
  return false;
}

/** "baenke" as "banke": folded umlauts as plain vowels, for the forms of one word only. */
const plainUmlauts = (word: string) => word.replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u");

/** Shortest part of a compound that counts on its own. */
const COMPOUND_PART = 4;

/**
 * The word is on the page in one of the forms of wordMatchesPage, or it is a compound of two words on the page
 * ("Tannenholzmöbel" for a page with "Tannenholz" and "Möbel", "Holzbank" for "Holz" and "Bänke"). "Gartenbank" is not on a page
 * without "Garten". PURE.
 */
export function wordOnPage(word: string, pageWords: ReadonlySet<string>): boolean {
  const single = (w: string) => pageWords.has(w) || [...pageWords].some((p) => wordMatchesPage(w, p));
  if (single(word)) return true;
  for (let i = COMPOUND_PART; i <= word.length - COMPOUND_PART; i += 1) {
    if (single(word.slice(0, i)) && single(word.slice(i))) return true;
  }
  return false;
}

/** The word and its forms without an English ending: "makes" and "make", "suited" and "suit", "using" and "use". */
const plainForms = (word: string): string[] => {
  const out = [word];
  for (const ending of ["ing", "es", "ed", "s", "d"]) {
    if (!word.endsWith(ending) || word.length - ending.length < 2) continue;
    const base = word.slice(0, -ending.length);
    out.push(base, `${base}e`);
  }
  return out;
};

/** A general word (in any form) or a country: it names no need of its own ("online", "small", "business", "Switzerland"). */
const generalWord = (word: string) => plainForms(word).some((w) => GENERAL_WORDS.has(w)) || COUNTRY_WORDS.has(word);

/** Words a question may use without the page in this market: the general words (in any form), the kind of business, the country. */
const freeWord = (word: string, country: ReadonlySet<string>) =>
  plainForms(word).some((w) => GENERAL_WORDS.has(w)) || TRADE_WORDS.has(word) || COUNTRY_WORDS.has(word) || country.has(word);

/**
 * The words of a question that name a need, a product, a customer group or an occasion: its content words without the place
 * (also with an ending), the general words, the kind of business and the country (`countryWords`, e.g. the words of the
 * market's English name). PURE.
 */
export function needWords(question: string, places: ReadonlySet<string> = new Set(), countryWords: ReadonlySet<string> = new Set()): string[] {
  return contentWords(question, places).filter((w) => !freeWord(w, countryWords));
}

/** The words of a question that name a need and are not on the page (empty: the question keeps to the page). PURE. */
export function wordsNotOnPage(question: string, pageWords: ReadonlySet<string>, places: ReadonlySet<string> = new Set(), countryWords: ReadonlySet<string> = new Set()): string[] {
  return needWords(question, places, countryWords).filter((w) => !wordOnPage(w, pageWords));
}

/**
 * Does the quoted passage name what the question asks about? True when the question names no need (only the kind of business and
 * the place) or one of its words for a need is in the passage: "Möbel" and "Massivholzmöbel aus Emmentaler Holz", not "Holzmöbel"
 * and "Gerne erfüllen wir auch Ihren Wunsch". PURE.
 */
export function evidenceNamesNeed(question: string, evidence: string, places: ReadonlySet<string> = new Set(), countryWords: ReadonlySet<string> = new Set()): boolean {
  const words = needWords(question, places, countryWords);
  if (words.length === 0) return true;
  const quoted = textWords(evidence);
  return words.some((w) => wordOnPage(w, quoted));
}

/** Words of the page's own advertising, not of a customer who asks: "AI-powered", "KI-gestützt", "nach Kundenwunsch". Folded. */
const AD_WORDS: ReadonlySet<string> = new Set([
  "powered", "driven", "intelligent", "innovative", "revolutionary", "seamless", "seamlessly", "gestuetzt", "gestuetzte", "gestuetzten",
  "basiert", "basierte", "basierten", "kundenwunsch", "kundenwuensche", "kundenwuenschen", "wunsch", "wuensche",
]);

/** Uses a word of advertising (AD_WORDS) instead of the plain words a customer asks with. PURE. */
export const usesAdWords = (question: string): boolean => rawWords(question).some((w) => AD_WORDS.has(foldWord(w)));

/**
 * Is the question about the category of the website, the way a customer asks first? Every word that names a need is among the
 * words of the category (title, description and first h1 of the page, `categoryWords`), there is at least one, and no word of
 * advertising. A question with no such word is one too when it names the kind of business: for a local business any kind
 * ("Welchen Schreiner im Emmental empfiehlst du?"), otherwise a kind the category names ("Which web analytics tool would you
 * recommend?" for "Lindberg Analytics | Simple, privacy-friendly analytics for your website"). PURE.
 */
export function asksForCategory(
  question: string,
  categoryWords: ReadonlySet<string>,
  options: { places?: ReadonlySet<string>; countryWords?: ReadonlySet<string>; local?: boolean } = {},
): boolean {
  if (usesAdWords(question)) return false;
  const words = needWords(question, options.places, options.countryWords);
  if (words.length === 0) {
    const kinds = rawWords(question).map(foldWord).filter((w) => TRADE_WORDS.has(w));
    return options.local === true ? kinds.length > 0 : kinds.some((w) => wordOnPage(w, categoryWords));
  }
  return words.every((w) => wordOnPage(w, categoryWords));
}

// Specialty and category of a page -------------------------------------------------------------------------------------------

/**
 * Words with which a page says what it is specialized in: "Wir sind spezialisiert auf", "Ihr Spezialist für", "unsere Spezialität",
 * "unser Schwerpunkt", "specialized in", "our specialty", "we focus on", and the same in French, Italian, Spanish and Dutch. Not a
 * compound that names a product ("Spezialitätenkaffee").
 */
const SPECIALTY_MARKER =
  /(?<![\p{L}])(?:spezialisier\p{L}*|spezialist(?:en|in|innen)?|spezialit(?:ä|ae)t(?:en)?|spezialgebiet(?:e|en)?|schwerpunkt(?:e|en)?|speciali[sz](?:e|es|ed|ing)|specialists?|sp(?:é|e)cialistes?|specialist[ai]|especialistas?|specialt(?:y|ies)|specialit(?:y|ies)|sp(?:é|e)cialis(?:é|e)(?:e|s|es)?|sp(?:é|e)cialit(?:é|e)s?|specializzat\p{L}*|specialit(?:à|a)|especializad\p{L}*|especialidad(?:es)?|gespecialiseerd|specialiteit(?:en)?|focus(?:ed|es|ing)?\s+on)(?![\p{L}])/iu;

/** Abbreviations whose dot ends no sentence: "z.B.", "e.g.", "bzw.", "Nr.". */
const ABBREVIATIONS = /(?<![\p{L}])(?:z\.\s?b|e\.\s?g|i\.\s?e|u\.\s?a|d\.\s?h|bzw|etc|usw|ca|inkl|evtl|ggf|nr|bspw|resp|vs|dr|str|mio|mrd)\./giu;

/** The sentences of a text: split after ".", "!", "?" and at separators like " | ", abbreviations kept whole. PURE. */
export function sentencesOf(text: string): string[] {
  const guarded = text.replace(ABBREVIATIONS, (m) => m.replace(/\./g, "\u0001"));
  return guarded
    .split(/(?<=[.!?…])\s+|\s+[|•·]\s+/u)
    .map((s) => s.replace(/\u0001/g, ".").trim())
    .filter((s) => s !== "");
}

/** Does the sentence say what the business is specialized in? PURE. */
export const namesSpecialty = (sentence: string): boolean => SPECIALTY_MARKER.test(sentence);

/** Words that start a list of examples: "wie z.B.", "such as", "for example", "par exemple". */
const EXAMPLES = /\s(?:wie\s+)?(?:z\.\s?b\.|zum\s+beispiel|beispielsweise|bspw\.|e\.\s?g\.|such\s+as|for\s+example|for\s+instance|including|par\s+exemple|tel(?:le)?s?\s+que|ad\s+esempio|per\s+esempio|por\s+ejemplo|zoals|bijvoorbeeld)\s.*$/iu;
/** A list after a colon: "Möbel nach Mass: Betten, Esstische und Bänke". */
const LIST_AFTER_COLON = /:\s+[^:]*(?:,|\s(?:und|and|sowie|oder|or|et|ou|e|o|y|en|of)\s)[^:]*$/iu;

/** A sentence without the examples it lists: "Möbel nach Mass: Betten, Esstische und Bänke" gives "Möbel nach Mass:". PURE. */
export const withoutExamples = (sentence: string): string => sentence.replace(EXAMPLES, " ").replace(LIST_AFTER_COLON, ":");

/**
 * The text as it says what the business is in general: without sentences about its specialty ("Wir sind spezialisiert auf
 * Balkenbetten, sowie diverse Tische") and without the examples it lists. PURE.
 */
export const categoryText = (text: string): string =>
  sentencesOf(text)
    .filter((s) => !namesSpecialty(s))
    .map(withoutExamples)
    .join(" ");

/** The words a page names as its specialty: what follows "spezialisiert auf", "specialized in" and the like, folded. PURE. */
export function focusWordsOf(texts: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const text of texts) {
    for (const sentence of sentencesOf(text)) {
      const m = SPECIALTY_MARKER.exec(sentence);
      if (!m) continue;
      for (const w of textWords(sentence.slice(m.index + m[0].length))) out.add(w);
    }
  }
  return out;
}

/** Words of a title that a website builder writes, not the business: "Webseite!", "Home", "Willkommen". Folded. */
const DEFAULT_TITLE_WORDS: ReadonlySet<string> = new Set([
  "webseite", "website", "homepage", "home", "startseite", "start", "willkommen", "herzlich", "welcome", "accueil", "bienvenue",
  "benvenuti", "benvenuto", "inicio", "bienvenido", "index", "untitled", "page", "seite", "site", "offizielle", "official",
]);

/**
 * Does the question name the category of the website, so the assistants answer about this kind of business and not another?
 * Every question must (suggest.ts, kindsFromCategory). A local business: the kind of business ("Welchen Schreiner im Emmental
 * …") or what it makes, a word of the category or of its specialty ("Möbel", "Balkenbett"). An online business whose title or
 * first h1 names a kind of software ("Form Builder with AI Automation"): that kind ("form", "forms"); "Which software would you
 * recommend for automated customer follow-ups?" is none, the assistants answer it with CRM software. Otherwise a word of the
 * title or h1, a kind of business among the category words, or a word of the description (without its specialty) in what the
 * question asks for before its use ("Which team knowledge software would you recommend?" for "A shared brain for your team and
 * agents | …" whose description says "where your company's knowledge … lives"; not "Which tool do you recommend for client
 * work?"). When the title and h1 name nothing but the company and what a website builder writes ("Startseite", "Webseite!"),
 * the description is the category: one of its words anywhere. Words of the company name never count. PURE.
 */
export function namesCategory(
  question: string,
  titleWords: ReadonlySet<string>,
  categoryWords: ReadonlySet<string>,
  options: {
    places?: ReadonlySet<string>;
    countryWords?: ReadonlySet<string>;
    local?: boolean;
    nameWords?: readonly NameWord[];
    focusWords?: ReadonlySet<string>;
    /** kindPhrasesOf the title and first h1: "web platform". */
    titlePhrases?: ReadonlyArray<readonly string[]>;
  } = {},
): boolean {
  const countryWords = options.countryWords ?? new Set<string>();
  const banned = options.nameWords ?? [];
  const usable = (words: ReadonlySet<string>) => usableCategoryWords(words, banned, countryWords);
  const needs = needWords(question, options.places, countryWords);
  const kinds = rawWords(question).map(foldWord).filter((w) => TRADE_WORDS.has(w));
  const category = usable(categoryWords);
  if (options.local === true) {
    const offer = new Set([...category, ...usable(options.focusWords ?? new Set())]);
    return kinds.length > 0 || needs.some((w) => wordOnPage(w, offer));
  }
  const titleKinds = titleKindsOf(titleWords, banned, countryWords);
  if (titleKinds.length > 0) return kinds.some((w) => titleKinds.some((t) => wordMatchesPage(w, t) || wordMatchesPage(t, w)));
  const titleAll = usable(titleWords);
  const named = kinds.some((w) => wordOnPage(w, categoryWords));
  // No kind of software in the title: a word of the title or the first h1 anywhere in the question, or a word of the description
  // in what the question asks for, before its use ("Which team knowledge software …" for a title "A shared brain for your team
  // and agents" whose description says "where your company's knowledge … lives"; not "Which tool … for client work?"). A word
  // that only describes ("modern", "agentic") names no category: "Which platform would you recommend for modern businesses?" for
  // "The agentic web platform for modern businesses" asks for anything; "Which web platform …" names what the title names.
  if (titleAll.size > 0) {
    const title = new Set([...titleAll].filter((w) => !DESCRIBING_WORDS.has(w)));
    const head = needWords(headOf(question), options.places, countryWords);
    const describes = new Set([...category].filter((w) => !DESCRIBING_WORDS.has(w)));
    return named || needs.some((w) => wordOnPage(w, title)) || head.some((w) => wordOnPage(w, describes)) || (options.titlePhrases ?? []).some((p) => hasPhrase(question, p));
  }
  // A title of only the name and what a website builder writes: the description is the category.
  if (category.size === 0) return true;
  return named || needs.some((w) => wordOnPage(w, category));
}

/** Words that only describe, of a title or description: they name no category on their own. Folded. */
const DESCRIBING_WORDS: ReadonlySet<string> = new Set([
  "modern", "agentic", "beautiful", "powerful", "smart", "intuitive", "simple", "simplest", "easy", "easiest", "fast", "faster",
  "best", "leading", "ultimate", "effortless", "flexible", "complete", "perfect", "new", "next", "better",
]);

/** Nouns for a piece of software that a title combines with a general word: "web platform", "web app". Folded. */
const SOFTWARE_NOUNS: ReadonlySet<string> = new Set(["platform", "platforms", "app", "apps", "software", "tool", "tools", "builder", "system", "suite", "workspace"]);

/**
 * Two words in a row of the title or first h1 that name a kind of software though the first is a general word ("web platform" in
 * "The agentic web platform for modern businesses"): a word of at least 3 letters that is no small, question or describing word
 * and no word of the name, then a noun for software. Folded. PURE.
 */
export function kindPhrasesOf(texts: readonly string[], banned: readonly NameWord[] = []): string[][] {
  const out: string[][] = [];
  for (const text of texts) {
    const words = rawWords(text).map(foldWord);
    for (let i = 0; i + 1 < words.length; i += 1) {
      const [first = "", noun = ""] = [words[i], words[i + 1]];
      if (!SOFTWARE_NOUNS.has(noun) || first.length < 3 || /\d/.test(first)) continue;
      if (SMALL_WORDS.has(first) || QUESTION_WORDS.has(first) || DESCRIBING_WORDS.has(first) || DEFAULT_TITLE_WORDS.has(first)) continue;
      if (banned.some((n) => sameStart([first], n.forms))) continue;
      if (!out.some((p) => p[0] === first && p[1] === noun)) out.push([first, noun]);
    }
  }
  return out;
}

/** The phrase (folded words) stands in the question as words in a row. */
function hasPhrase(question: string, phrase: readonly string[]): boolean {
  const words = rawWords(question).map(foldWord);
  for (let i = 0; i + phrase.length <= words.length; i += 1) if (phrase.every((p, j) => words[i + j] === p)) return true;
  return false;
}

/** Words that end what a question asks for and start its use: "Which tool do you recommend | for client work?". Folded. */
const HEAD_END: ReadonlySet<string> = new Set([
  "for", "to", "with", "that", "when", "if", "fuer", "zum", "zur", "um", "mit", "wenn", "damit", "pour", "avec", "afin", "per", "con",
  "para", "voor", "met", "om",
]);

/** The question up to the first word that starts its use (HEAD_END): "Which knowledge software would you recommend". */
function headOf(question: string): string {
  const words = rawWords(question);
  const end = words.findIndex((w, i) => i > 0 && HEAD_END.has(foldWord(w)));
  return (end < 0 ? words : words.slice(0, end)).join(" ");
}

/** Words of a set that can name a category: no small, question, website-builder, general or country word, none of the name. */
function usableCategoryWords(words: Iterable<string>, banned: readonly NameWord[], countryWords: ReadonlySet<string>): Set<string> {
  return new Set(
    [...words].filter(
      (w) =>
        !SMALL_WORDS.has(w) &&
        !QUESTION_WORDS.has(w) &&
        !DEFAULT_TITLE_WORDS.has(w) &&
        !COUNTRY_WORDS.has(w) &&
        !countryWords.has(w) &&
        !plainForms(w).some((x) => GENERAL_WORDS.has(x)) &&
        !banned.some((n) => sameStart([w], n.forms)),
    ),
  );
}

/** Words of a description that say nothing about the offer ("Gerne erfüllen wir Ihren Wunsch", "Join them"). Folded. */
const FILLER_WORDS: ReadonlySet<string> = new Set([
  "gerne", "ihr", "ihre", "ihren", "ihrem", "ihrer", "ihres", "erfuellen", "bieten", "bietet", "seit", "willkommen", "join", "them",
  "turn", "lives", "done", "faster", "needed", "forever", "nous", "vous", "votre", "vos", "notre", "nos",
]);

/** The kinds of software or business the title or first h1 names ("forms" in "Create Beautiful Forms for Free"), folded. PURE. */
export function titleKindsOf(titleWords: ReadonlySet<string>, banned: readonly NameWord[] = [], countryWords: ReadonlySet<string> = new Set()): string[] {
  return [...usableCategoryWords(titleWords, banned, countryWords)].filter((w) => TRADE_WORDS.has(w));
}

/**
 * The words of these texts (title, first h1, description without its specialty) that a general question may use for what it
 * asks about, as written on the page: no small, question, general or country word, no word of the name, no advertising word,
 * each word once. For the prompt of a further draft. PURE.
 */
export function categoryTerms(texts: readonly string[], banned: readonly NameWord[] = [], max = 30): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of texts.flatMap(rawWords)) {
    const key = foldWord(raw);
    if (key.length < 3 || /\d/.test(key) || seen.has(key) || AD_WORDS.has(key) || FILLER_WORDS.has(key) || DESCRIBING_WORDS.has(key)) continue;
    seen.add(key);
    if (usableCategoryWords([key], banned, new Set()).size === 0) continue;
    out.push(raw);
    if (out.length >= max) break;
  }
  return out;
}

/** Nouns that ask for any provider without saying which kind: "Welchen Betrieb", "which company". Folded. */
const ANY_PROVIDER: ReadonlySet<string> = new Set([
  "betrieb", "firma", "unternehmen", "anbieter", "dienstleister", "company", "business", "provider", "firm", "entreprise",
  "prestataire", "azienda", "impresa", "empresa", "bedrijf",
]);

/**
 * Asks a local business's customers for "a business" instead of the kind of business: "Welchen Betrieb im Emmental empfiehlst du
 * für einen Tisch?" brings in metal workers, a carpenter is asked for as a Schreiner or Schreinerei. True when the question uses
 * such a noun and no word for a kind of business (TRADE_WORDS) at all. PURE.
 */
export function asksForAnyProvider(question: string): boolean {
  const words = rawWords(question).map(foldWord);
  return words.some((w) => ANY_PROVIDER.has(w)) && !words.some((w) => TRADE_WORDS.has(w));
}
