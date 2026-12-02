// Hosts and domains. PURE: no network.
//
// The own site is matched by HOST at a dot boundary, never with "contains": example.com never matches notexample.com,
// and example-blog.net is a different site. The checked domain counts with all its subdomains (blog.example.com is own).

export interface HostRule {
  /** Host without a leading www, lower case, ASCII (punycode). */
  host: string;
  /** true: every subdomain belongs to the site as well. */
  withSubdomains: boolean;
}

/** Host from a domain ("www.x.com"), a URL ("https://x.com/path") or "x.com/path". null when nothing usable is in it. */
export function hostOf(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (raw === "") return null;
  try {
    // URL lower-cases and converts internationalised domains to punycode: both sides of every comparison go through here.
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`).hostname.replace(/\.$/, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}

export const stripWww = (host: string): string => (host.startsWith("www.") ? host.slice(4) : host);

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

export class InvalidDomainError extends Error {
  constructor(input: string) {
    super(`Not a valid domain: "${input.slice(0, 100)}". Use a bare domain like example.com.`);
    this.name = "InvalidDomainError";
  }
}

/**
 * Normalises what a person types into a bare host: "https://www.Example.com/about" becomes "example.com".
 * Keeps other subdomains ("shop.example.com" stays). Throws InvalidDomainError for anything that is not a public-looking domain
 * (no dot, IP address, invalid label, "localhost").
 */
export function normalizeDomain(input: string): string {
  if (typeof input !== "string") throw new InvalidDomainError(String(input));
  const raw = input.trim();
  if (raw === "" || raw.length > 300) throw new InvalidDomainError(raw);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && !/^https?:\/\//i.test(raw)) throw new InvalidDomainError(raw);
  const host = hostOf(raw);
  if (!host) throw new InvalidDomainError(raw);
  const bare = stripWww(host);
  const labels = bare.split(".");
  if (labels.length < 2 || labels.some((l) => !LABEL.test(l))) throw new InvalidDomainError(raw);
  // The last label is a TLD: letters or punycode, never all digits (that would be an IPv4 address).
  const tld = labels[labels.length - 1] ?? "";
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/.test(tld)) throw new InvalidDomainError(raw);
  return bare;
}

/** Rules for the own site: the domain with all subdomains, plus optional extra domains (other own sites). */
export function ownRules(domain: string, extra: readonly string[] = []): HostRule[] {
  const rules = new Map<string, HostRule>();
  for (const value of [domain, ...extra]) {
    const host = hostOf(value);
    if (!host) continue;
    const base = stripWww(host);
    rules.set(base, { host: base, withSubdomains: true });
  }
  return [...rules.values()];
}

/** Does this domain or URL belong to one of the rules? */
export function isOwn(domainOrUrl: string | null | undefined, rules: readonly HostRule[]): boolean {
  const host = hostOf(domainOrUrl);
  if (!host) return false;
  const base = stripWww(host);
  return rules.some((rule) => base === rule.host || (rule.withSubdomains && host.endsWith(`.${rule.host}`)));
}

const TWO_PART_ENDING = /\.(?:co|com|org|net|ac|gov|edu|ltd|plc)\.[a-z]{2}$/;

/** The registrable domain (site): "docs.acme.com" gives "acme.com", "shop.acme.co.uk" gives "acme.co.uk". A heuristic, no suffix list. */
export function siteOf(domain: string): string {
  const host = stripWww(domain.toLowerCase());
  const labels = host.split(".");
  const keep = TWO_PART_ENDING.test(host) ? 3 : 2;
  return labels.length <= keep ? host : labels.slice(-keep).join(".");
}

/** Same site or one a subdomain of the other, compared at the dot boundary. */
export function sameSite(a: string, b: string): boolean {
  const x = stripWww(a.toLowerCase());
  const y = stripWww(b.toLowerCase());
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`);
}

// Country and language --------------------------------------------------------------------------------------------

const COUNTRY_BY_SUFFIX: ReadonlyArray<[string, string]> = [
  [".co.uk", "GB"],
  [".org.uk", "GB"],
  [".uk", "GB"],
  [".ch", "CH"],
  [".de", "DE"],
  [".at", "AT"],
  [".fr", "FR"],
  [".it", "IT"],
];

/** Country from the domain ending: .ch CH, .de DE, .at AT, .fr FR, .it IT, .co.uk GB, anything else US. */
export function countryFromDomain(domain: string): string {
  const host = (hostOf(domain) ?? domain).toLowerCase();
  for (const [suffix, country] of COUNTRY_BY_SUFFIX) if (host.endsWith(suffix)) return country;
  return "US";
}

const LANGUAGE_BY_COUNTRY: Readonly<Record<string, string>> = {
  CH: "de",
  DE: "de",
  AT: "de",
  LI: "de",
  FR: "fr",
  BE: "fr",
  LU: "fr",
  IT: "it",
  ES: "es",
  MX: "es",
  NL: "nl",
  PT: "pt",
  BR: "pt",
  SE: "sv",
  DK: "da",
  NO: "nb",
  FI: "fi",
  PL: "pl",
  CZ: "cs",
  JP: "ja",
  US: "en",
  GB: "en",
  IE: "en",
  CA: "en",
  AU: "en",
  NZ: "en",
};

/** Language for the questions, from the country (CH is German). Unknown countries get English. */
export function languageForCountry(country: string): string {
  return LANGUAGE_BY_COUNTRY[country.trim().toUpperCase()] ?? "en";
}

/** ISO 3166-1 alpha-2 in upper case, or null. */
export function normalizeCountry(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const c = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : null;
}

/** A BCP 47 tag such as "de", "en-GB", "pt-BR", or null. */
export function normalizeLanguage(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const l = value.trim();
  if (!/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(l)) return null;
  const [first, ...rest] = l.split("-");
  return [first?.toLowerCase(), ...rest.map((p) => (p.length === 2 ? p.toUpperCase() : p))].join("-");
}

const COUNTRY_NAMES: Readonly<Record<string, string>> = {
  CH: "Switzerland",
  DE: "Germany",
  AT: "Austria",
  LI: "Liechtenstein",
  FR: "France",
  IT: "Italy",
  GB: "United Kingdom",
  US: "United States",
  ES: "Spain",
  NL: "Netherlands",
  BE: "Belgium",
  LU: "Luxembourg",
  IE: "Ireland",
  CA: "Canada",
  AU: "Australia",
  NZ: "New Zealand",
};

export function countryName(country: string): string {
  return COUNTRY_NAMES[country.toUpperCase()] ?? country.toUpperCase();
}

const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  de: "German",
  en: "English",
  fr: "French",
  it: "Italian",
  es: "Spanish",
  nl: "Dutch",
  pt: "Portuguese",
  sv: "Swedish",
  da: "Danish",
  nb: "Norwegian",
  fi: "Finnish",
  pl: "Polish",
  cs: "Czech",
  ja: "Japanese",
};

export function languageName(language: string): string {
  const base = language.split("-")[0]?.toLowerCase() ?? language;
  return LANGUAGE_NAMES[base] ?? language;
}
