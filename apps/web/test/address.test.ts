import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Address } from "@/components/address";
import { AnswerMarkdown } from "@/components/answer-markdown";
import { sourceIds } from "@/components/answers-list";
import { addressPieces, decodePunycode, readableHost, readableUrlText } from "@/lib/address";
import { reminderIcs } from "@/lib/reminder";
import { countSources, sourcesForPage } from "@/lib/sources";
import { ownRules } from "@seenstat/core";

describe("readable addresses", () => {
  it("shows internationalised names as people write them", () => {
    expect(decodePunycode("bodenacherkchen-9vb")).toBe("bodenacherküchen");
    expect(readableHost("xn--bodenacherkchen-9vb.ch")).toBe("bodenacherküchen.ch");
    expect(readableHost("www.xn--mnchen-3ya.de")).toBe("www.münchen.de");
    expect(readableUrlText("xn--bcher-kva.ch/shop/a")).toBe("bücher.ch/shop/a");
    expect(readableHost("example.com")).toBe("example.com");
    // Not valid punycode, or letters of another script (a look-alike address): stays as it is
    expect(readableHost("xn--!!.ch")).toBe("xn--!!.ch");
    expect(readableHost("xn--80ak6aa92e.com")).toBe("xn--80ak6aa92e.com");
  });

  it("breaks long addresses only after a dot, a hyphen or a slash, never right before the ending", () => {
    expect(addressPieces("braettlisberger.ch")).toEqual(["braettlisberger.ch"]);
    expect(addressPieces("brunnhalder-schreinerei.ch/angebot")).toEqual(["brunnhalder-", "schreinerei.ch/", "angebot"]);
    expect(addressPieces("learn.g2.com/best-tools/")).toEqual(["learn.", "g2.com/", "best-", "tools/"]);
    expect(addressPieces("www.example.co.uk")).toEqual(["www.", "example.", "co.uk"]);
    expect(addressPieces("localhost")).toEqual(["localhost"]);
    const html = renderToStaticMarkup(createElement(Address, { text: "brunnhalder-schreinerei.ch" }));
    expect(html).toBe('<span class="addr">brunnhalder-<wbr/>schreinerei.ch</span>');
  });

  it("lists sources with readable addresses and the registrable site", () => {
    const [source] = sourcesForPage([{ url: "https://www.xn--bodenacherkchen-9vb.ch/kontakt/", domain: "xn--bodenacherkchen-9vb.ch", title: null, index: 4 }]);
    expect(source).toEqual({
      url: "https://www.xn--bodenacherkchen-9vb.ch/kontakt/",
      domain: "bodenacherküchen.ch",
      site: "xn--bodenacherkchen-9vb.ch",
      label: "bodenacherküchen.ch/kontakt",
      titled: false,
      refs: [4],
    });
    expect(sourcesForPage([{ url: "https://learn.g2.com/best", domain: "learn.g2.com", title: "Best" }])[0]!.site).toBe("g2.com");
  });
});

describe("websites the AIs used, counted from the listed pages", () => {
  const page = (url: string, title: string | null = null) => ({ url, domain: new URL(url).hostname.replace(/^www\./, ""), title });

  it("counts each website once per usable answer, splits directories from companies, keeps the own website apart", () => {
    const answers = [
      { status: "ok", sources: sourcesForPage([page("https://learn.g2.com/a"), page("https://www.g2.com/b"), page("https://rival.example/x"), page("https://example.com/")]) },
      { status: "ok", sources: sourcesForPage([page("https://g2.com/c"), page("https://support.google.com/forms"), page("https://www.microsoft.com/forms")]) },
      { status: "error", sources: sourcesForPage([page("https://g2.com/d")]) },
    ];
    const counts = countSources(answers, ownRules("example.com"), new Set(["microsoft.com"]));
    expect(counts.own).toBe(1);
    expect(counts.directories).toEqual([
      { key: "g2.com", label: "g2.com", count: 2 },
      { key: "google.com", label: "google.com", count: 1 },
    ]);
    // microsoft.com is the site of a recommended company here, so it counts as a company
    expect(counts.companies).toEqual([
      { key: "microsoft.com", label: "microsoft.com", count: 1 },
      { key: "rival.example", label: "rival.example", count: 1 },
    ]);
  });
});

describe("references [n] in an answer", () => {
  it("link only to a source with exactly that number, otherwise stay text", () => {
    const sources = sourcesForPage(Array.from({ length: 20 }, (_, i) => ({ url: `https://s${i + 1}.example/`, domain: `s${i + 1}.example`, index: i + 1 })));
    const { refs } = sourceIds("q2-perplexity-1", { sources });
    const html = renderToStaticMarkup(createElement(AnswerMarkdown, { text: "Google Forms is free.[31][32] Typeform looks good.[3]", matcher: null, refs }));
    expect(html).toContain('<a href="#q2-perplexity-1-s3" class="cite">[3]</a>');
    expect(html).toContain("[31][32]");
    expect(html).not.toContain("#q2-perplexity-1-s31");
  });
});

describe("calendar reminder", () => {
  it("is an all-day event on the day a new check is possible, with the link to the result", () => {
    const ics = reminderIcs({
      id: "abc123",
      domain: "example.com",
      from: "2026-12-31T23:50:00.000Z",
      resultUrl: "https://seenstat.com/check/abc123",
      siteUrl: "https://seenstat.com/",
      now: new Date("2026-12-01T12:00:00Z"),
    });
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101\r\n");
    expect(ics).toContain("DTSTAMP:20261201T120000Z\r\n");
    expect(ics).toContain("SUMMARY:Check example.com again with Seenstat\r\n");
    expect(ics).toContain("DESCRIPTION:A new free check of example.com is possible from today: https://seenstat.com/. Last result: https://seenstat.com/check/abc123\r\n");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});
