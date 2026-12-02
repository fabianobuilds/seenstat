import { describe, expect, it } from "vitest";
import { isPublicAddress, normalizeCountry, normalizeDomain, validateDomain } from "@/lib/domain";
import { fakeResolver } from "./helpers";

describe("normalizeDomain", () => {
  it.each([
    ["example.com", "example.com"],
    ["Example.COM", "example.com"],
    ["  example.co.uk ", "example.co.uk"],
    ["https://www.Example.com/path?q=1#top", "example.com"],
    ["http://shop.example.com", "shop.example.com"],
    ["example.com:8080", "example.com"],
    ["example.com.", "example.com"],
    ["www.example.ch/", "example.ch"],
    ["bücher.de", "xn--bcher-kva.de"],
  ])("%s gives %s", (input, expected) => {
    expect(normalizeDomain(input)).toEqual({ ok: true, domain: expected });
  });

  it.each([
    [""],
    ["   "],
    ["not a domain"],
    ["example"],
    ["exa_mple.com"],
    ["-example.com"],
    ["example-.com"],
    ["a..com"],
    ["ftp://example.com"],
    ["javascript:alert(1)"],
    [`${"a".repeat(64)}.com`],
    [`${"a".repeat(60)}.`.repeat(5) + "com"],
    ["example.c"],
  ])("refuses %j as invalid", (input) => {
    expect(normalizeDomain(input)).toEqual({ ok: false, error: "invalid" });
  });

  it("refuses non strings", () => {
    expect(normalizeDomain(123)).toEqual({ ok: false, error: "invalid" });
    expect(normalizeDomain(null)).toEqual({ ok: false, error: "invalid" });
  });

  it.each([["127.0.0.1"], ["http://127.0.0.1/admin"], ["10.0.0.1:80"], ["[::1]"], ["::1"], ["2130706433"], ["0x7f.1"], ["127.1"], ["https://[fd00::1]/"]])(
    "refuses the IP address %s",
    (input) => {
      expect(normalizeDomain(input)).toEqual({ ok: false, error: "ip_address" });
    },
  );

  it.each([["localhost"], ["foo.localhost"], ["printer.local"], ["intranet.corp"], ["router.home.arpa"], ["site.test"], ["db.internal"], ["x.example"]])(
    "refuses the non public name %s",
    (input) => {
      expect(normalizeDomain(input)).toEqual({ ok: false, error: "not_public" });
    },
  );
});

describe("isPublicAddress", () => {
  it.each([["8.8.8.8"], ["93.184.215.14"], ["2606:4700:4700::1111"]])("%s is public", (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
  it.each([
    ["10.1.2.3"],
    ["172.16.0.1"],
    ["172.31.255.255"],
    ["192.168.1.1"],
    ["127.0.0.1"],
    ["169.254.169.254"],
    ["100.64.0.1"],
    ["0.0.0.0"],
    ["224.0.0.1"],
    ["255.255.255.255"],
    ["::1"],
    ["::"],
    ["fc00::1"],
    ["fd12:3456::1"],
    ["fe80::1"],
    ["::ffff:127.0.0.1"],
    ["::ffff:8.8.8.8"],
    ["2001:db8::1"],
    ["ff02::1"],
    ["not an ip"],
  ])("%s is not public", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });
});

describe("validateDomain", () => {
  it("accepts a domain with public addresses", async () => {
    const resolver = fakeResolver({ "example.com": { v4: ["93.184.215.14"], v6: ["2606:2800:21f:cb07:6820:80da:af6b:8b2c"] } });
    expect(await validateDomain("https://www.example.com", resolver)).toEqual({ ok: true, domain: "example.com" });
  });

  it("falls back to www when the bare name has no records", async () => {
    const resolver = fakeResolver({ "www.example.org": { v4: ["93.184.215.14"] } });
    expect(await validateDomain("example.org", resolver)).toEqual({ ok: true, domain: "example.org" });
  });

  it.each([
    [{ v4: ["10.0.0.5"] }],
    [{ v4: ["127.0.0.1"] }],
    [{ v4: ["169.254.169.254"] }],
    [{ v4: ["93.184.215.14", "192.168.1.10"] }],
    [{ v6: ["fc00::1"] }],
    [{ v6: ["::ffff:127.0.0.1"] }],
    [{ v6: ["::1"] }],
  ])("refuses a domain that resolves to a private network: %j", async (records) => {
    const resolver = fakeResolver({ "intern.example.net": records });
    expect(await validateDomain("intern.example.net", resolver)).toEqual({ ok: false, error: "not_public" });
  });

  it("reports an unknown domain", async () => {
    expect(await validateDomain("does-not-exist.com", fakeResolver({}))).toEqual({ ok: false, error: "not_found" });
  });

  it("reports DNS errors other than missing records as not found", async () => {
    const resolver = {
      resolve4: async () => {
        throw Object.assign(new Error("boom"), { code: "EBADRESP" });
      },
      resolve6: async () => [],
    };
    expect(await validateDomain("example.com", resolver)).toEqual({ ok: false, error: "not_found" });
  });

  it("checks the syntax before asking DNS", async () => {
    let asked = false;
    const resolver = {
      resolve4: async () => {
        asked = true;
        return ["93.184.215.14"];
      },
      resolve6: async () => [],
    };
    expect(await validateDomain("localhost", resolver)).toEqual({ ok: false, error: "not_public" });
    expect(asked).toBe(false);
  });
});

describe("normalizeCountry", () => {
  it("accepts empty and two letters", () => {
    expect(normalizeCountry(undefined)).toEqual({ ok: true, country: null });
    expect(normalizeCountry("ch")).toEqual({ ok: true, country: "CH" });
  });
  it("refuses anything else", () => {
    expect(normalizeCountry("CHE")).toEqual({ ok: false });
    expect(normalizeCountry(41)).toEqual({ ok: false });
  });
});
