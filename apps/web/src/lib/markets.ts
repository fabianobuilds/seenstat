// Markets a visitor can choose for the free check. Plain data, safe for the browser (no core import).

export interface Market {
  /** ISO 3166-1 alpha-2, or "" for automatic (from the ending of the web address). */
  code: string;
  label: string;
}

export const MARKETS: readonly Market[] = [
  { code: "", label: "Automatic (from .ch, .de, .com …)" },
  { code: "US", label: "United States" },
  { code: "GB", label: "United Kingdom" },
  { code: "CH", label: "Switzerland" },
  { code: "DE", label: "Germany" },
  { code: "AT", label: "Austria" },
  { code: "FR", label: "France" },
  { code: "IT", label: "Italy" },
];

const CODES = new Set(MARKETS.map((m) => m.code).filter(Boolean));

/** A chosen market: null for automatic, the upper case code for a listed market, "invalid" for anything else. */
export function parseMarket(input: unknown): string | null | "invalid" {
  if (input === undefined || input === null || input === "") return null;
  if (typeof input !== "string") return "invalid";
  const code = input.trim().toUpperCase();
  if (code === "") return null;
  return CODES.has(code) ? code : "invalid";
}
