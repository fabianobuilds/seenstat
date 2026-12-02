import { describe, expect, it } from "vitest";
import { countryFromDomain, hostOf, InvalidDomainError, isOwn, languageForCountry, normalizeCountry, normalizeDomain, normalizeLanguage, ownRules, sameSite, siteOf } from "./domain";

describe("normalizeDomain", () => {
  it("turns what people type into a bare host", () => {
    expect(normalizeDomain("https://www.Example.com/about?x=1")).toBe("example.com");
    expect(normalizeDomain("  example.com.  ")).toBe("example.com");
    expect(normalizeDomain("shop.example.co.uk")).toBe("shop.example.co.uk");
    expect(normalizeDomain("http://www.acme-tools.io")).toBe("acme-tools.io");
    expect(normalizeDomain("bäckerei-muster.ch")).toBe("xn--bckerei-muster-5hb.ch");
  });

  it("rejects what is not a public-looking domain", () => {
    for (const bad of ["", "localhost", "127.0.0.1", "http://10.0.0.1/", "ftp://example.com", "not a domain", "-bad-.com", "example", "a..com"]) {
      expect(() => normalizeDomain(bad), bad).toThrow(InvalidDomainError);
    }
  });
});

describe("own site", () => {
  it("matches the domain and all subdomains at the dot boundary", () => {
    const rules = ownRules("acme.com");
    expect(isOwn("acme.com", rules)).toBe(true);
    expect(isOwn("https://www.acme.com/pricing", rules)).toBe(true);
    expect(isOwn("blog.acme.com", rules)).toBe(true);
    expect(isOwn("notacme.com", rules)).toBe(false);
    expect(isOwn("acme.com.evil.net", rules)).toBe(false);
    expect(isOwn(null, rules)).toBe(false);
  });

  it("sameSite compares at the dot boundary in both directions", () => {
    expect(sameSite("acme.com", "docs.acme.com")).toBe(true);
    expect(sameSite("www.acme.com", "acme.com")).toBe(true);
    expect(sameSite("acme.com", "notacme.com")).toBe(false);
  });

  it("siteOf keeps the registrable domain", () => {
    expect(siteOf("docs.acme.com")).toBe("acme.com");
    expect(siteOf("www.acme.com")).toBe("acme.com");
    expect(siteOf("shop.acme.co.uk")).toBe("acme.co.uk");
    expect(siteOf("acme.io")).toBe("acme.io");
  });

  it("hostOf returns null for unusable input", () => {
    expect(hostOf("no host")).toBeNull();
    expect(hostOf(undefined)).toBeNull();
    expect(hostOf("https://a.b.example.org/x")).toBe("a.b.example.org");
  });
});

describe("country and language", () => {
  it("derives the country from the ending, anything else is US", () => {
    expect(countryFromDomain("example.ch")).toBe("CH");
    expect(countryFromDomain("example.de")).toBe("DE");
    expect(countryFromDomain("example.at")).toBe("AT");
    expect(countryFromDomain("example.fr")).toBe("FR");
    expect(countryFromDomain("example.it")).toBe("IT");
    expect(countryFromDomain("example.co.uk")).toBe("GB");
    expect(countryFromDomain("example.com")).toBe("US");
    expect(countryFromDomain("example.app")).toBe("US");
  });

  it("derives the language from the country, Switzerland is German, unknown is English", () => {
    expect(languageForCountry("CH")).toBe("de");
    expect(languageForCountry("de")).toBe("de");
    expect(languageForCountry("FR")).toBe("fr");
    expect(languageForCountry("IT")).toBe("it");
    expect(languageForCountry("GB")).toBe("en");
    expect(languageForCountry("ZZ")).toBe("en");
  });

  it("normalises country and language input", () => {
    expect(normalizeCountry(" ch ")).toBe("CH");
    expect(normalizeCountry("Switzerland")).toBeNull();
    expect(normalizeLanguage("EN-gb")).toBe("en-GB");
    expect(normalizeLanguage("de")).toBe("de");
    expect(normalizeLanguage("german!")).toBeNull();
  });
});
