// The badge for READMEs (GET /badge/<domain>.svg) and the block "Show it in your README" on the result page.
// Only example.com and typeform.com (a large known brand); no real AI call, the database is an in-memory PGlite.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), notFound: () => { throw new Error("not found"); } }));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});

import { GET } from "@/app/badge/[file]/route";
import CheckPage from "@/app/check/[id]/page";
import ExamplePage from "@/app/example/page";
import { CheckView } from "@/components/check-view";
import { BADGE_CACHE, BADGE_CACHE_ON_ERROR, badgeDomain, badgeResponse, latestCount } from "@/lib/badge";
import { badgeColorsFrom, badgeLayout, badgeSvg, badgeValue, DEFAULT_BADGE_COLORS, escapeXml, readmeSnippet } from "@/lib/badge-svg";
import { getCheck } from "@/lib/checks";
import { closeDb, query } from "@/lib/db";
import { RESULT_KEEP_DAYS } from "@/lib/limits";
import { BADGE_CSP } from "@/lib/security-headers";
import { toCheckView, type CheckRow } from "@/lib/view";
import nextConfig from "../next.config";
import { fakeEnv, realEnv, resetDb, sampleResult } from "./helpers";

const get = (file: string) => GET(new Request(`http://localhost/badge/${encodeURIComponent(file)}`), { params: Promise.resolve({ file }) });

async function insert(
  id: string,
  domain: string,
  opts: { status?: string; at: string; mentionedEvery?: number; fake?: boolean; result?: unknown },
): Promise<void> {
  const status = opts.status ?? "done";
  const result = opts.result !== undefined ? opts.result : status === "done" ? sampleResult(domain, { mentionedEvery: opts.mentionedEvery ?? 4 }) : null;
  await query(
    `insert into checks (id, domain, country, status, input, result, ip_hash, created_at, finished_at)
     values ($1, $2, 'US', $3, $4::jsonb, $5::jsonb, 'hash', $6::timestamptz, $6::timestamptz)`,
    [id, domain, status, JSON.stringify({ domain, country: null, fake: opts.fake ?? false }), result === null ? null : JSON.stringify(result), opts.at],
  );
}

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://seenstat.com");
  vi.stubEnv("SEENSTAT_FAKE_ENGINE", "");
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeDb();
});

describe("the SVG of the badge", () => {
  it("escapes markup and drops characters XML does not allow", () => {
    expect(escapeXml(`<script>alert("x")</script> & 'y'`)).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &apos;y&apos;");
    expect(escapeXml("a\u0000b\u001fc\u000bd")).toBe("abcd");
    // A lone surrogate goes, a whole character outside the basic plane stays
    expect(escapeXml("x\ud800y \u{1F600}")).toBe("xy \u{1F600}");
    expect(escapeXml("tab\tnew\nline")).toBe("tab\tnew\nline");
  });

  it("never puts a text into the SVG unescaped", () => {
    const svg = badgeSvg({ value: `<b onload="x">&`, title: `"><script>alert(1)</script>`, muted: false });
    expect(svg).not.toMatch(/<script|<b |onload="/);
    expect(svg).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(svg).toContain("&lt;b onload=&quot;x&quot;&gt;&amp;");
    expect(svg).toContain(`aria-label="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"`);
  });

  it("draws label and count in black and white, without script, style, links or outside resources", () => {
    const svg = badgeSvg({ value: badgeValue({ hits: 14, total: 16 }, "seenstat.com"), title: "AI answers for typeform.com: named in 14 of 16", muted: false });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="203" height="20" viewBox="0 0 203 20" role="img"')).toBe(true);
    expect(svg).toContain(">AI answers</text>");
    expect(svg).toContain(">named in 14 of 16</text>");
    expect(svg).toContain('<title>AI answers for typeform.com: named in 14 of 16</title>');
    // Left black with light text, right light with black text, a thin grey line around
    expect(svg).toContain(`<rect width="78" height="20" fill="${DEFAULT_BADGE_COLORS.bg}"/>`);
    expect(svg).toContain(`<rect x="78" width="125" height="20" fill="${DEFAULT_BADGE_COLORS.accent}"/>`);
    expect(svg).toContain(`fill="${DEFAULT_BADGE_COLORS.accentFg}" textLength="112.2"`);
    expect(svg).toContain(`stroke="${DEFAULT_BADGE_COLORS.border}"`);
    expect(svg).not.toMatch(/<script|<style|style=|href|<image|<foreignObject|@import|url\((?!#r\))/i);
    expect(svg.match(/<svg/g)).toHaveLength(1);
    expect(svg.endsWith("</svg>")).toBe(true);
  });

  it("the invitation without a check is grey on the right", () => {
    const svg = badgeSvg({ value: badgeValue(null, "seenstat.com"), title: "t", muted: true });
    expect(svg).toContain(">check on seenstat.com</text>");
    expect(svg).toContain(`fill="${DEFAULT_BADGE_COLORS.border}"/></g>`);
    expect(badgeLayout("check on seenstat.com").width).toBe(78 + Math.ceil(21 * 6.6 + 12));
  });

  it("takes colours from tokens.css only when they are hex colours", () => {
    expect(badgeColorsFrom({ "color-bg": "#000", "color-fg": "#fff" })).toMatchObject({ bg: "#000", fg: "#fff" });
    expect(badgeColorsFrom({ "color-bg": `red" onload="x`, "color-fg": "url(x)" })).toEqual(DEFAULT_BADGE_COLORS);
  });

  it("the Markdown snippet links the badge to the result", () => {
    expect(readmeSnippet("https://seenstat.com/badge/typeform.com.svg", "https://seenstat.com/check/AbC_123-xyz0")).toBe(
      "[![AI answers](https://seenstat.com/badge/typeform.com.svg)](https://seenstat.com/check/AbC_123-xyz0)",
    );
  });
});

describe("which addresses are a badge", () => {
  it("a domain with .svg, written as everywhere on the site", () => {
    expect(badgeDomain("typeform.com.svg")).toBe("typeform.com");
    expect(badgeDomain("WWW.TypeForm.com.svg")).toBe("typeform.com");
    expect(badgeDomain("shop.example.com.svg")).toBe("shop.example.com");
    expect(badgeDomain("xn--bcher-kva.example.ch.svg")).toBe("xn--bcher-kva.example.ch");
  });

  it("nothing else", () => {
    for (const file of [
      "typeform.com",
      "typeform.com.png",
      "typeform.svg",
      ".svg",
      "localhost.svg",
      "127.0.0.1.svg",
      "example.test.svg",
      "router.local.svg",
      "a..b.com.svg",
      "-bad.com.svg",
      "<script>.svg",
      "%3Cscript%3E.com.svg",
      "typeform.com/x.svg",
      "https:typeform.com.svg",
      "typeform.com .svg",
      `${"a".repeat(300)}.com.svg`,
    ]) {
      expect(badgeDomain(file), file).toBeNull();
    }
    expect(badgeDomain(undefined)).toBeNull();
    expect(badgeDomain(["typeform.com.svg"])).toBeNull();
  });
});

describe("GET /badge/<domain>.svg", () => {
  it("answers 404 without a body for an address that is no valid domain", async () => {
    for (const file of ["localhost.svg", "127.0.0.1.svg", "<script>alert(1)</script>.svg", "typeform.com.png", "nope.svg"]) {
      const response = await get(file);
      expect(response.status, file).toBe(404);
      expect(await response.text(), file).toBe("");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });

  it("without a finished check: the invitation, with the headers of an image that cannot run anything", async () => {
    const response = await get("typeform.com.svg");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600, s-maxage=3600");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const csp = response.headers.get("content-security-policy")!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toMatch(/script-src|unsafe/);
    const svg = await response.text();
    expect(svg).toContain(">check on seenstat.com</text>");
    expect(svg).toContain("<title>AI answers for typeform.com: check on seenstat.com</title>");
  });

  it("with a finished check: the count its result page shows", async () => {
    await insert("chk-typeform", "typeform.com", { at: "2026-12-01T10:00:00Z", mentionedEvery: 4 });
    const svg = await (await get("typeform.com.svg")).text();
    expect(svg).toContain(">named in 4 of 16</text>");
    // The same numbers as "Named in 4 of 16 answers" on the result page
    const view = toCheckView((await getCheck("chk-typeform"))!);
    expect(view.result!.allLine).toMatch(/^Named in 4 of 16 answers/);
    expect(view.result!.overall.mentioned).toMatchObject({ hits: 4, total: 16 });
    // www. and capitals give the same badge
    expect(await (await get("www.TypeForm.com.svg")).text()).toBe(svg);
  });

  it("the newest finished check counts; running, failed, empty and other domains do not", async () => {
    await insert("old", "typeform.com", { at: "2026-11-01T10:00:00Z", mentionedEvery: 4 });
    await insert("new", "typeform.com", { at: "2026-11-20T10:00:00Z", mentionedEvery: 3 });
    await insert("running", "typeform.com", { at: "2026-12-01T09:00:00Z", status: "running" });
    await insert("failed", "typeform.com", { at: "2026-12-01T10:00:00Z", status: "failed" });
    const empty = sampleResult("typeform.com");
    empty.summary.overall.mentioned = { hits: 0, total: 0, share: 0, ci95: [0, 0] };
    await insert("empty", "typeform.com", { at: "2026-12-01T11:00:00Z", result: empty });
    await insert("sub", "help.typeform.com", { at: "2026-12-01T12:00:00Z", mentionedEvery: 1 });
    expect(await latestCount("typeform.com", false)).toEqual({ id: "new", hits: 6, total: 16 });
    expect(await (await get("typeform.com.svg")).text()).toContain(">named in 6 of 16</text>");
    expect(await (await get("help.typeform.com.svg")).text()).toContain(">named in 16 of 16</text>");
  });

  it("example results of the test engine only while it is on, real ones only while it is off", async () => {
    await insert("fake", "example.com", { at: "2026-12-01T10:00:00Z", fake: true, mentionedEvery: 1 });
    expect(await (await badgeResponse("example.com.svg", { env: realEnv })).text()).toContain(">check on seenstat.com</text>");
    expect(await (await badgeResponse("example.com.svg", { env: fakeEnv })).text()).toContain(">named in 16 of 16</text>");
    // In production the test engine is refused, so its results never show there either
    const production = { ...fakeEnv, VERCEL_ENV: "production" };
    expect(await (await badgeResponse("example.com.svg", { env: production })).text()).toContain(">check on seenstat.com</text>");
  });

  it("a stored count that is not a whole number gives the invitation, never its text", async () => {
    const broken = sampleResult("typeform.com");
    (broken.summary.overall.mentioned as unknown as { hits: string }).hits = "<script>";
    await insert("broken", "typeform.com", { at: "2026-12-01T10:00:00Z", result: broken });
    const svg = await (await get("typeform.com.svg")).text();
    expect(svg).toContain(">check on seenstat.com</text>");
    expect(svg).not.toContain("script");
  });

  it("a database error gives the invitation for a short while, no error text, no secret in the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const env = { ...realEnv, DATABASE_URL: "postgres://user:topsecret@db.invalid/x" };
    const response = await badgeResponse("typeform.com.svg", {
      env,
      load: async () => {
        throw new Error("connect failed for postgres://user:topsecret@db.invalid/x");
      },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(BADGE_CACHE_ON_ERROR);
    const svg = await response.text();
    expect(svg).toContain(">check on seenstat.com</text>");
    expect(svg).not.toMatch(/connect|failed|error/i);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).not.toContain("topsecret");
    expect(BADGE_CACHE).toBe("public, max-age=3600, s-maxage=3600");
  });

  it("on the server the badge gets its own strict policy, set after the one of the pages", async () => {
    const entries = await nextConfig.headers!();
    const badge = entries.findIndex((e) => e.source === "/badge/:file");
    expect(badge).toBe(entries.length - 1);
    expect(entries.findIndex((e) => e.source === "/:path*")).toBeLessThan(badge);
    expect(entries[badge]!.headers).toEqual([
      { key: "Content-Security-Policy", value: BADGE_CSP },
      { key: "X-Content-Type-Options", value: "nosniff" },
    ]);
  });

  it("only reads: no AI is asked and no check is started", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    try {
      await get("typeform.com.svg");
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(await query("select id from checks")).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("on the result page: Show it in your README", () => {
  const row = (status: CheckRow["status"] = "done"): CheckRow => ({
    id: "AbC_123-xyz0",
    domain: "typeform.com",
    status,
    input: { fake: false },
    result: status === "done" ? sampleResult("typeform.com", { mentionedEvery: 4 }) : null,
    progress: null,
    error: status === "failed" ? "engine_error" : null,
    created_at: "2026-12-01T10:00:00.000Z",
    finished_at: status === "done" ? "2026-12-01T10:01:30.000Z" : null,
  });
  const badge = {
    image: "https://seenstat.com/badge/typeform.com.svg",
    link: "https://seenstat.com/badge/typeform.com",
    preview: "/badge/typeform.com.svg?check=AbC_123-xyz0",
  };
  const render = (props: Parameters<typeof CheckView>[0]) => renderToStaticMarkup(createElement(CheckView, props));

  it("a finished check shows the badge and the snippet with a Copy button", () => {
    const html = render({ initial: toCheckView(row()), badge });
    expect(html).toContain(">Show it in your README</h2>");
    expect(html).toContain(`<img src="/badge/typeform.com.svg?check=AbC_123-xyz0" alt="AI answers badge of typeform.com" height="20"/>`);
    expect(html).toContain("<code>[![AI answers](https://seenstat.com/badge/typeform.com.svg)](https://seenstat.com/badge/typeform.com)</code>");
    expect(html).toMatch(/<button type="button" class="button-secondary">Copy<\/button>/);
    expect(html).toContain(`Results are kept for ${RESULT_KEEP_DAYS} days`);
    // After the link to the result, before "When to check again"
    expect(html.indexOf("Show it in your README")).toBeGreaterThan(html.indexOf("Copy the link to this result"));
    expect(html.indexOf("Show it in your README")).toBeLessThan(html.indexOf("When to check again"));
    expect(html).not.toMatch(/[—–]/);
  });

  it("not while the check runs, not after it failed, not on the example and not without the links", () => {
    for (const status of ["queued", "running", "failed"] as const) {
      expect(render({ initial: toCheckView(row(status)), badge }), status).not.toContain("Show it in your README");
    }
    expect(render({ initial: toCheckView(row()), badge, example: true })).not.toContain("Show it in your README");
    expect(render({ initial: toCheckView(row()) })).not.toContain("Show it in your README");
    expect(renderToStaticMarkup(createElement(ExamplePage))).not.toContain("Show it in your README");
  });

  it("the page of a stored check builds the links from the address of the site", async () => {
    await insert("AbC_123-xyz0", "typeform.com", { at: new Date().toISOString(), mentionedEvery: 4 });
    const element = await CheckPage({ params: Promise.resolve({ id: "AbC_123-xyz0" }), searchParams: Promise.resolve({}) });
    const html = renderToStaticMarkup(element);
    expect(html).toContain("[![AI answers](https://seenstat.com/badge/typeform.com.svg)](https://seenstat.com/badge/typeform.com)");
    expect(html).toContain(`src="/badge/typeform.com.svg?check=AbC_123-xyz0"`);
  });
});

describe("the stable link of a badge", () => {
  it("leads to the newest result, to the home page without one, and refuses anything that is no domain", async () => {
    const { badgeRedirect } = await import("@/lib/badge");
    const withResult = await badgeRedirect("typeform.com", { load: async () => ({ id: "AbC_123-xyz0" }) });
    expect(withResult.status).toBe(302);
    expect(withResult.headers.get("Location")).toBe("/check/AbC_123-xyz0");
    expect(withResult.headers.get("Cache-Control")).toBe("public, max-age=300, s-maxage=300");
    const without = await badgeRedirect("example.com", { load: async () => null });
    expect(without.headers.get("Location")).toBe("/");
    const failing = await badgeRedirect("example.com", { load: async () => { throw new Error("db down"); } });
    expect(failing.headers.get("Location")).toBe("/");
    const odd = await badgeRedirect("example.com", { load: async () => ({ id: "../../admin" }) });
    expect(odd.headers.get("Location")).toBe("/");
    expect((await badgeRedirect("not a domain")).status).toBe(404);
    expect((await badgeRedirect("example.com.svg")).status).toBe(404);
  });
});
