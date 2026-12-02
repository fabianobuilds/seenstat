// The place of the company in one answer: 1st when the answer named it before any other company, 2nd when it named one other
// company first, and so on. Pure and safe for the browser.
//
// From the names the core read (Answer.providers, in order of appearance, the own brand left out): the place is 1 plus the
// companies whose name (or web address) comes before the company's own first mention in the text. When a company of that list
// cannot be found in the text, its place is unknown and so is the company's: no place is better than a wrong one. Without
// names (older results, or the name step did not run) the core's `position` counts, the rank among the web addresses in the
// text, when it has one.
//
// A company whose full name is not in the text (the core read "Holzfux Schreiner", the text says "holzfux") still counts as after
// the company when one of the longer words of its name is in the text and none of them comes before the company's own mention.
// When one of those words comes before it, or none is in the text at all, the place stays unknown.
import type { Answer } from "@seenstat/core";

const SPECIAL = /[.*+?^${}()|[\]\\]/g;
const escape = (value: string) => value.replace(SPECIAL, "\\$&");

/** Where a name first appears in a text as a whole word, any case, several spaces allowed; -1 if not. */
export function firstMention(text: string, name: string): number {
  const words = name.trim().split(/\s+/).filter((w) => w !== "");
  if (words.length === 0) return -1;
  let pattern: RegExp;
  try {
    pattern = new RegExp(`(^|[^\\p{L}\\p{N}])(${words.map(escape).join("\\s+")})(?![\\p{L}\\p{N}])`, "iu");
  } catch {
    return -1;
  }
  const match = pattern.exec(text);
  return match ? match.index + (match[1]?.length ?? 0) : -1;
}

/** Where the counted name (brandMatcher of answer-text.ts) first appears in a text; -1 if not. */
export function firstBrandMention(text: string, matcher: RegExp | null): number {
  if (!matcher) return -1;
  const match = new RegExp(matcher.source, matcher.flags.replace("g", "")).exec(text);
  return match ? match.index + (match[1]?.length ?? 0) : -1;
}

/** The words of a name with 4 letters or more: "Holzfux Schreiner" gives Holzfux and Schreiner, "HubelmatterRäume GmbH" HubelmatterRäume. */
export function wordsOf(name: string): string[] {
  return [...new Set(name.split(/[^\p{L}\p{N}]+/u).filter((w) => [...w].length >= 4))];
}

type Placeable =Pick<Answer, "status" | "mentioned" | "text" | "position"> & {
  providers?: readonly { name: string; domain?: string }[] | unknown;
};

/**
 * The providers named before the company in one answer that named it, as indices into its providers, or null when the answer did
 * not name it, has no list of names, or the order is not known (see the notes on top).
 */
export function providersBefore(answer: Placeable, matcher: RegExp | null): number[] | null {
  if (answer.status !== "ok" || !answer.mentioned) return null;
  const providers = Array.isArray(answer.providers) ? (answer.providers as { name?: unknown; domain?: unknown }[]) : null;
  const text = typeof answer.text === "string" ? answer.text : "";
  if (!providers || text === "") return null;
  const own = firstBrandMention(text, matcher);
  if (own < 0) return null;
  const before: number[] = [];
  for (const [index, provider] of providers.entries()) {
    const name = typeof provider?.name === "string" ? provider.name : "";
    const domain = typeof provider?.domain === "string" ? provider.domain : "";
    const found = [name, domain].filter((n) => n.trim() !== "").map((n) => firstMention(text, n)).filter((i) => i >= 0);
    if (found.length > 0) {
      if (Math.min(...found) < own) before.push(index);
      continue;
    }
    // Not found by its full name: after the company only when its words are in the text, all of them after the company
    const words = wordsOf(name).map((w) => firstMention(text, w)).filter((i) => i >= 0);
    if (words.length === 0 || Math.min(...words) < own) return null;
  }
  return before;
}

/** The place of the company in one answer that named it, or null when the answer did not name it or the place is not known. */
export function placeInAnswer(answer: Placeable, matcher: RegExp | null): number | null {
  if (answer.status !== "ok" || !answer.mentioned) return null;
  const providers = Array.isArray(answer.providers) ? answer.providers : null;
  const text = typeof answer.text === "string" ? answer.text : "";
  if (providers && text !== "") {
    const before = providersBefore(answer, matcher);
    return before === null ? null : before.length + 1;
  }
  const position = answer.position;
  return typeof position === "number" && Number.isInteger(position) && position >= 1 ? position : null;
}
