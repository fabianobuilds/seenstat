// Text from other people's websites and from AI answers ends up on a public result page under our name. These checks keep the
// obvious abuse out: coarse words, phone numbers and e-mail addresses. PURE. A light version: a determined person can still
// write something odd, but not an insult, a phone number to call or an address to write to.

/**
 * Coarse words, insults and slurs in German, English, French and Italian, matched as whole words. Kept short on purpose: words
 * with an everyday meaning in another language or trade ("retard" is French for delay, "scampi" starts with "scam", "bâtard" is
 * a bread, "truffe" a truffle, "criminal" belongs to every criminal lawyer) are not on it.
 */
const COARSE_WORDS: readonly string[] = [
  // English
  "fuck\\p{L}*", "motherfuck\\p{L}*", "shit(?:s|ty|head|heads)?", "bullshit", "asshole\\p{L}*", "arsehole\\p{L}*", "bitch\\p{L}*",
  "bastards?", "cunts?", "dickheads?", "wank(?:er|ers|ing)", "twats?", "whores?", "sluts?", "idiot(?:s|ic)?", "morons?", "moronic",
  "crooks?", "scam(?:s|mer|mers|my)?", "nigg(?:a|as|er|ers|az)", "nazis?",
  // German
  "schei(?:ss|ß)\\p{L}*", "arschl[oö]ch\\p{L}*", "arsch", "fotzen?", "huren?", "hurensohn", "hurensöhne", "wichser", "schlampen?",
  "idioten", "idiotin(?:nen)?", "vollidiot(?:en)?", "betrüger(?:in|innen|n)?", "abzocke(?:r|rei|n)?", "verbrecher(?:in|innen|n)?",
  "missgeburt(?:en)?", "spast(?:i|is|en)?", "kanaken?", "neger(?:in|n)?",
  // French
  "merde\\p{L}*", "putains?", "connards?", "connasses?", "salopes?", "encul[ée]\\p{L}*", "putes?", "escroc(?:s|querie|queries)?",
  "arnaque(?:s|ur|urs)?", "nègres?", "idiote?s?", "crétine?s?",
  // Italian
  "cazz(?:o|i|ata|ate)", "merda", "stronz[oaie]", "vaffancul[oa]", "puttan[ae]", "troi[ae]", "coglion[ei]", "idiot[ai]",
  "truffa(?:tore|tori)?", "froci", "frocio",
];

const COARSE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${COARSE_WORDS.join("|")})(?![\\p{L}\\p{N}])`, "iu");
/** A phone number: at least 7 digits, possibly with spaces, dots, dashes, slashes, brackets and a leading + in between. */
const PHONE_RUN = /[+(]?\d[\d\s().\/-]{5,}\d/g;
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/u;

function hasPhoneNumber(text: string): boolean {
  for (const m of text.matchAll(PHONE_RUN)) {
    if ((m[0].match(/\d/g) ?? []).length >= 7) return true;
  }
  return false;
}

/**
 * True when a text is not fit for our result page: a coarse word, insult or slur (German, English, French, Italian, whole
 * words), a phone number or an e-mail address. PURE.
 */
export function textLooksAbusive(text: string): boolean {
  if (typeof text !== "string" || text === "") return false;
  const t = text.normalize("NFKC");
  return COARSE.test(t) || hasPhoneNumber(t) || (t.includes("@") && EMAIL.test(t));
}

/** A run of at least `min` digits, single spaces, dots, slashes or dashes allowed between them ("0800 555 0100"). PURE. */
export function hasDigitRun(text: string, min: number): boolean {
  const run = new RegExp(`\\d(?:[\\s./-]?\\d){${Math.max(0, min - 1)},}`);
  return run.test(text);
}

/**
 * Text of a website as it goes into a prompt: control characters, invisible direction marks and zero-width characters become
 * spaces, angle brackets are removed (nothing in the text can close or open our own markers), whitespace is collapsed. PURE.
 */
export function cleanForPrompt(text: string, max = 600): string {
  const t = text
    .normalize("NFKC")
    // C0 and C1 controls, line and paragraph separators, direction marks and overrides, zero-width characters, BOM.
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, " ")
    .replace(/[<>\u2039\u203a\u2329\u232a\u27e8\u27e9\u3008\u3009\ufe64\ufe65\uff1c\uff1e]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}
