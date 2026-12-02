import { describe, expect, it, vi } from "vitest";
import { isRedirect, resolveRedirect, resolveSources } from "./redirect";
import type { Source } from "./types";

const REDIRECT = "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEmmT9GhEDQ";
const source = (url: string, title: string | null = null): Source => ({ url, domain: new URL(url).hostname.replace(/^www\./, ""), title });
const response = (status: number, location?: string) => new Response(null, { status, headers: location ? { location } : {} });

describe("resolveRedirect", () => {
  it("takes the target from the Location header of a 302, asks with HEAD and does not follow by itself", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => response(302, "https://www.acme-tools.com/"));
    expect(await resolveRedirect(REDIRECT, { fetch: fetchFn })).toBe("https://www.acme-tools.com/");
    expect(fetchFn.mock.calls[0]?.[1]).toMatchObject({ method: "HEAD", redirect: "manual" });
  });

  it("no redirect, no Location, relative target or an error: null or absolute, never a throw", async () => {
    expect(await resolveRedirect(REDIRECT, { fetch: async () => response(200) })).toBeNull();
    expect(await resolveRedirect(REDIRECT, { fetch: async () => response(302) })).toBeNull();
    expect(await resolveRedirect(REDIRECT, { fetch: async () => response(301, "/elsewhere") })).toBe("https://vertexaisearch.cloud.google.com/elsewhere");
    expect(await resolveRedirect(REDIRECT, { fetch: async () => response(302, "javascript:alert(1)") })).toBeNull();
    expect(await resolveRedirect(REDIRECT, { fetch: async () => { throw new Error("network down"); } })).toBeNull();
  });
});

describe("resolveSources", () => {
  it("resolves only Gemini redirects, keeps the old URL and leaves other sources alone", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => response(302, "https://www.Acme-Tools.com/pricing?utm_source=x"));
    const s = await resolveSources([source("https://beta-tools.com/guide", "Beta"), source(REDIRECT, "Acme")], { fetch: fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(s[0]).toEqual({ url: "https://beta-tools.com/guide", domain: "beta-tools.com", title: "Beta" });
    expect(s[1]).toEqual({ url: "https://www.acme-tools.com/pricing", domain: "acme-tools.com", title: "Acme", redirectedFrom: REDIRECT });
  });

  it("keeps the old source when resolving fails and drops duplicate targets", async () => {
    const s = await resolveSources([source(REDIRECT), source(`${REDIRECT}2`), source(`${REDIRECT}3`)], {
      fetch: async (input) => (String(input).endsWith("3") ? response(500) : response(302, "https://www.example.org/")),
    });
    expect(s.map((x) => x.url)).toEqual(["https://www.example.org/", `${REDIRECT}3`]);
    expect(s[1]?.redirectedFrom).toBeUndefined();
  });

  it("drops a title that only repeats the target domain, keeps numbers, and merges two redirects to one page", async () => {
    const s = await resolveSources([{ ...source(REDIRECT, "acme-tools.com"), index: 4 }, { ...source(`${REDIRECT}2`, "Acme pricing"), index: 7 }], {
      fetch: async () => response(302, "https://www.acme-tools.com/pricing"),
    });
    expect(s).toEqual([{ url: "https://www.acme-tools.com/pricing", domain: "acme-tools.com", title: "Acme pricing", index: 4, redirectedFrom: REDIRECT }]);
  });

  it("recognises only the Google redirect host", () => {
    expect(isRedirect(REDIRECT)).toBe(true);
    expect(isRedirect("https://www.google.com/search?q=x")).toBe(false);
    expect(isRedirect("no url")).toBe(false);
  });
});
