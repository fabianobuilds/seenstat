// Checks and normalises the website a visitor enters.
// Accepted: a public host name with a real TLD that resolves in DNS to public addresses only.
// Refused: IP addresses, localhost, reserved and internal names, and names that resolve to private, loopback or reserved networks
// (the measuring core may fetch the site, so nothing inside a private network may be reachable through it).

import { promises as dnsPromises } from "node:dns";
import { isIP } from "node:net";
import { isPublicAddress } from "@seenstat/core";

export type DomainError = "invalid" | "ip_address" | "not_public" | "not_found";

export type DomainResult = { ok: true; domain: string } | { ok: false; error: DomainError };

export const DOMAIN_ERROR_MESSAGES: Record<DomainError, string> = {
  invalid: "That does not look like a website address. Try something like example.com.",
  ip_address: "Please enter a domain name, not an IP address.",
  not_public: "Please enter a public website, not a local or private address.",
  not_found: "We could not find this domain. Please check the spelling.",
};

/** Names that never belong to a public website. */
const RESERVED_TLDS = new Set([
  "localhost",
  "local",
  "localdomain",
  "internal",
  "intranet",
  "private",
  "corp",
  "home",
  "lan",
  "test",
  "example",
  "invalid",
  "onion",
  "arpa",
]);

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const TLD = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/**
 * Turns user input into a bare lower case host without "www.", or an error.
 * Accepts full URLs ("https://www.Example.com/path?x"), host with port, a trailing dot and international names (punycode).
 */
export function normalizeDomain(input: unknown): DomainResult {
  if (typeof input !== "string") return { ok: false, error: "invalid" };
  const raw = input.trim();
  if (!raw || raw.length > 2048 || /\s/.test(raw)) return { ok: false, error: "invalid" };

  // Bracketed IPv6 or a bare IP, with or without scheme
  const bare = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split(/[/?#]/)[0] ?? "";
  if (bare.startsWith("[") || isIP(bare) || isIP(bare.replace(/:\d+$/, ""))) return { ok: false, error: "ip_address" };

  let host: string;
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, error: "invalid" };
    host = url.hostname;
  } catch {
    return { ok: false, error: "invalid" };
  }

  host = host.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") || isIP(host)) return { ok: false, error: "ip_address" };
  if (host.startsWith("www.")) host = host.slice(4);
  if (!host || host.length > 253) return { ok: false, error: "invalid" };

  if (host === "localhost" || host.endsWith(".localhost")) return { ok: false, error: "not_public" };
  const labels = host.split(".");
  if (labels.length < 2 || labels.some((label) => !LABEL.test(label))) return { ok: false, error: "invalid" };
  const tld = labels[labels.length - 1]!;
  if (!TLD.test(tld)) {
    // All-numeric hosts like 0x7f.1 or 127.1 end in a non-alphabetic label
    return { ok: false, error: /^[0-9x]+$/.test(tld) ? "ip_address" : "invalid" };
  }
  if (RESERVED_TLDS.has(tld)) return { ok: false, error: "not_public" };
  if (host === "home.arpa" || host.endsWith(".home.arpa")) return { ok: false, error: "not_public" };
  return { ok: true, domain: host };
}

// The list of non-public networks lives in the core, so the web app and the homepage reader use the same one.
export { isPublicAddress };

export interface Resolver {
  resolve4: (host: string) => Promise<string[]>;
  resolve6: (host: string) => Promise<string[]>;
}

const NO_RECORD = new Set(["ENODATA", "ENOTFOUND", "NXDOMAIN", "ESERVFAIL", "EREFUSED", "ETIMEOUT", "ECONNREFUSED"]);

/** DNS with a short timeout, without /etc/hosts (that could map any name to localhost). */
export function systemResolver(): Resolver {
  const resolver = new dnsPromises.Resolver({ timeout: 3000, tries: 2 });
  return {
    resolve4: (host) => resolver.resolve4(host),
    resolve6: (host) => resolver.resolve6(host),
  };
}

async function addresses(host: string, resolver: Resolver): Promise<string[]> {
  const settle = (p: Promise<string[]>) =>
    p.catch((error: NodeJS.ErrnoException) => {
      if (error && typeof error.code === "string" && NO_RECORD.has(error.code)) return [] as string[];
      throw error;
    });
  const [v4, v6] = await Promise.all([settle(resolver.resolve4(host)), settle(resolver.resolve6(host))]);
  return [...v4, ...v6];
}

/**
 * Normalises and checks in DNS. The domain must resolve (directly or as www.) and every address must be public.
 */
export async function validateDomain(input: unknown, resolver: Resolver = systemResolver()): Promise<DomainResult> {
  const normalized = normalizeDomain(input);
  if (!normalized.ok) return normalized;
  const { domain } = normalized;
  let found: string[];
  try {
    found = await addresses(domain, resolver);
    if (found.length === 0) found = await addresses(`www.${domain}`, resolver);
  } catch {
    return { ok: false, error: "not_found" };
  }
  if (found.length === 0) return { ok: false, error: "not_found" };
  if (!found.every(isPublicAddress)) return { ok: false, error: "not_public" };
  return { ok: true, domain };
}

/** ISO 3166-1 alpha-2 in upper case, or null for empty input. Throws nothing; invalid values give "invalid". */
export function normalizeCountry(input: unknown): { ok: true; country: string | null } | { ok: false } {
  if (input === undefined || input === null || input === "") return { ok: true, country: null };
  if (typeof input !== "string" || !/^[a-zA-Z]{2}$/.test(input.trim())) return { ok: false };
  return { ok: true, country: input.trim().toUpperCase() };
}
