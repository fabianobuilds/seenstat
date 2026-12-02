// Formatting shared by the page and the share image.
import type { Rate } from "@seenstat/core";

export const percent = (share: number) => `${Math.round(share * 100)}%`;

export function rangeText(rate: Rate): string {
  return `${percent(rate.ci95[0])} to ${percent(rate.ci95[1])}`;
}

export const answers = (n: number) => (n === 1 ? "1 answer" : `${n} answers`);

export function measuredOn(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** "a, b and c" */
export function joinList(items: readonly string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * A company name as it stands in a sentence. A name with a comma or the word "and" in it goes in quotes, so "Brättlisberger, Die
 * Holzmanufaktur" does not read as two companies in a list. "und" in a German name cannot be mistaken for the list.
 */
export function companyName(name: string): string {
  const trimmed = name.trim();
  return /,|\sand\s/i.test(trimmed) ? `"${trimmed}"` : trimmed;
}

/** Company names in a sentence: "A, "B, C" and D". */
export function companyList(names: readonly string[]): string {
  return joinList(names.map(companyName));
}

/** At most this many company names in one line (round 8): beyond it four names and "and N others", never "and 1 other". */
export const MAX_NAMES_IN_LINE = 5;

/**
 * Names in one line, at most MAX_NAMES_IN_LINE: all of them when they fit, else the first four and how many more (always 2 or
 * more, so "and 1 other" never hides a single name). `others` counts names beyond `names` that the caller does not have.
 */
export function namesInLine(names: readonly string[], others = 0): string {
  const total = names.length + others;
  if (total <= MAX_NAMES_IN_LINE && others === 0) return companyList(names);
  const shown = names.slice(0, Math.min(names.length, MAX_NAMES_IN_LINE - 1));
  const rest = total - shown.length;
  if (shown.length === 0) return `${rest} companies`;
  return `${shown.map(companyName).join(", ")} and ${rest === 1 ? "one more" : `${rest} others`}`;
}

/** "2 December 2026, 12:00 UTC" */
export function measuredAt(iso: string): string {
  const date = new Date(iso);
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  return `${measuredOn(iso)}, ${time} UTC`;
}

const ORDINAL_SUFFIX: Record<string, string> = { one: "st", two: "nd", few: "rd", other: "th" };
const ordinalRules = new Intl.PluralRules("en-GB", { type: "ordinal" });

/** 1st, 2nd, 3rd, 4th, 11th, 22nd */
export function ordinal(n: number): string {
  return `${n}${ORDINAL_SUFFIX[ordinalRules.select(n)] ?? "th"}`;
}

/** "(5 answers)" stays on one line: a non-breaking space between the number and its unit, for texts shown on the page. */
export function keepUnits(text: string): string {
  return text.replace(/\((\d+) (answers?)\)/g, "($1\u00a0$2)");
}
