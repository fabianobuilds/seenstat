// Finds where the counted name appears in an answer, so the page can mark it (the Markdown itself is rendered by
// components/answer-markdown.tsx). Pure and safe for the browser.
// The name matching follows termInText of @seenstat/core (whole word, any case, several spaces, possessive s), written
// without lookbehind so it also runs in older Safari.

export interface Inline {
  text: string;
  strong?: boolean;
  mark?: boolean;
}

const SPECIAL = /[.*+?^${}()|[\]\\]/g;
const escape = (value: string) => value.replace(SPECIAL, "\\$&");

/** A regex that finds the counted name or the own domain in text, or null when there is nothing to find. */
export function brandMatcher(terms: readonly string[], domain: string): RegExp | null {
  const alternatives: string[] = [];
  const own = domain.trim().toLowerCase().replace(/^www\./, "");
  // The domain first, so "linear.app" is marked as a whole and not only "linear"
  if (own) alternatives.push(`(?:https?:\\/\\/)?(?:[\\p{L}\\p{N}-]+\\.)*${escape(own)}(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}])`);
  const unique = [...new Set(terms.map((t) => t.trim()).filter((t) => t !== ""))].sort((a, b) => b.length - a.length);
  for (const term of unique) {
    alternatives.push(`${term.split(/\s+/).map(escape).join("\\s+")}(?:['\u2019]?s)?(?![\\p{L}\\p{N}])`);
  }
  if (alternatives.length === 0) return null;
  try {
    return new RegExp(`(^|[^\\p{L}\\p{N}])(${alternatives.join("|")})`, "giu");
  } catch {
    return null;
  }
}

/** Splits text into plain and marked pieces. */
export function highlight(text: string, matcher: RegExp | null): Inline[] {
  if (!matcher || text === "") return text === "" ? [] : [{ text }];
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(new RegExp(matcher.source, matcher.flags))) {
    const start = (match.index ?? 0) + (match[1]?.length ?? 0);
    const found = match[2] ?? "";
    if (!found) continue;
    if (start > last) out.push({ text: text.slice(last, start) });
    out.push({ text: found, mark: true });
    last = start + found.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
