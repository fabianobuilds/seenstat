import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isPublicAddress } from "./address";
import { addressInText, attributes, boundLookup, contactOf, decodeEntities, defaultResolve, isBlockedHostName, parsePage, phoneInText, placesFromText, readHomepage, stripTags } from "./page";

// defaultResolve: lookups are answered here, never by the network.
const dnsLookup = vi.hoisted(() => ({ impl: async (_host: string): Promise<Array<{ address: string; family: number }>> => [{ address: "93.184.216.34", family: 4 }] }));
vi.mock("node:dns/promises", () => ({ lookup: (host: string) => dnsLookup.impl(host) }));

const publicDns = async () => ["93.184.216.34"];
const html = (body: string, type = "text/html; charset=utf-8", status = 200, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "Content-Type": type, ...extra } });

const PAGE = `<!doctype html><html lang="en"><head>
<title>Acme Tools &amp; Co | Project tracking for small teams</title>
<meta name="description" content="Plan, track and ship work. Free for teams up to 10.">
<meta property="og:site_name" content="Acme Tools">
<script>document.write("<h1>not a heading</h1>")</script>
</head><body><!-- <h2>hidden</h2> --><h1>Ship <em>faster</em></h1><h2>Roadmaps</h2><h3>Pricing</h3><h2>Roadmaps</h2></body></html>`;

describe("parsePage", () => {
  it("reads title, description, site name, headings and language, ignoring scripts and comments", () => {
    expect(parsePage(PAGE, "https://acme-tools.com/")).toEqual({
      url: "https://acme-tools.com/",
      title: "Acme Tools & Co | Project tracking for small teams",
      description: "Plan, track and ship work. Free for teams up to 10.",
      siteName: "Acme Tools",
      headings: ["Ship faster", "Roadmaps", "Pricing"],
      firstHeading: "Ship faster",
      lang: "en",
      places: [],
      text: "Ship faster Roadmaps Pricing Roadmaps",
      contact: { address: false, phone: false },
    });
  });

  it("copes with an empty document", () => {
    expect(parsePage("", "https://x.com/")).toEqual({ url: "https://x.com/", title: null, description: null, siteName: null, headings: [], firstHeading: null, lang: null, places: [], text: null, contact: { address: false, phone: false } });
  });

  it("keeps the first h1 apart from menu headings that come before it", () => {
    const page = parsePage("<html><body><h3>Platform</h3><h2>Tools</h2><h1>Your favorite forms</h1><h1>Second</h1></body></html>", "https://x.com/");
    expect(page.headings).toEqual(["Platform", "Tools", "Your favorite forms", "Second"]);
    expect(page.firstHeading).toBe("Your favorite forms");
  });

  it("finds where a local business is: JSON-LD address, area served, geo tags and a postal code in the footer", () => {
    const local = `<html lang="de"><head><title>Schreinerei Holzwerk</title>
<meta name="geo.placename" content="Langnau i.E.">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"LocalBusiness","name":"Holzwerk",
"address":{"@type":"PostalAddress","streetAddress":"Dorfstrasse 1","postalCode":"3550","addressLocality":"Langnau im Emmental","addressRegion":"BE"},
"areaServed":[{"@type":"AdministrativeArea","name":"Emmental"},"Oberaargau"]}</script></head>
<body><nav>Home Kontakt</nav><main><h1>Tannenholz nach Mass</h1><p>Seit 2016 bauen wir Tische.</p></main>
<footer>Holzwerk GmbH, Dorfstrasse 1, 3550 Langnau im Emmental. © 2026 Alle Rechte vorbehalten.</footer></body></html>`;
    const page = parsePage(local, "https://holzwerk.example/");
    expect(page.places).toEqual(["3550 Langnau im Emmental", "BE", "Emmental", "Oberaargau"]);
    expect(page.text).toBe("Tannenholz nach Mass Seit 2016 bauen wir Tische.");
  });

  it("reads postal codes with a town, not years or amounts, and US towns with their state", () => {
    expect(placesFromText("Since 2016 Was ist das? Seit 2019 Wir bauen. © 2026 Alle Rechte. 1200 Kunden. Besuchen Sie uns in 8001 Zürich oder 3011 Bern.")).toEqual(["8001 Zürich", "3011 Bern"]);
    expect(placesFromText("Visit us at 500 Main St, Austin, TX 78701.")).toEqual(["Austin, TX"]);
  });

  it("sees whether the homepage shows a street address and a phone number: text, JSON-LD and tel: links", () => {
    const footer = (text: string) => parsePage(`<html><body><main><h1>Tische</h1></main><footer>${text}</footer></body></html>`, "https://x.ch/").contact;
    expect(footer("Talmatter Tannenholzmöbel, Dorfstrasse 12a, 3556 Trub. Tel. 034 402 12 34")).toEqual({ address: true, phone: true });
    // The case of the carpenter: a form and an e-mail address, no street, no number.
    expect(footer("Kontakt Teilen Sie uns! Impressum | Datenschutz | Sitemap")).toEqual({ address: false, phone: false });
    const jsonLd = `<html><head><script type="application/ld+json">{"@type":"LocalBusiness","telephone":"+41 34 402 12 34","address":{"@type":"PostalAddress","streetAddress":"Dorfstrasse 1","postalCode":"3550"}}</script></head><body><h1>Holz</h1></body></html>`;
    expect(parsePage(jsonLd, "https://x.ch/").contact).toEqual({ address: true, phone: true });
    expect(parsePage(`<html><body><a href="tel:+41344021234">Anrufen</a></body></html>`, "https://x.ch/").contact).toEqual({ address: false, phone: true });
    // A postal code with a town alone is a place, not an address.
    expect(footer("Wir liefern in die ganze Schweiz ab 3550 Langnau.")).toEqual({ address: false, phone: false });
  });

  it("knows the usual forms of addresses in Switzerland, Germany, Austria and the USA", () => {
    expect(addressInText("Bahnhofstr. 5, 10115 Berlin")).toBe(true);
    expect(addressInText("Kirchgasse 3 · A-6020 Innsbruck")).toBe(true);
    expect(addressInText("Am Rain 7, 6300 Zug")).toBe(true);
    expect(addressInText("Rue du Lac 3, 1003 Lausanne")).toBe(true);
    expect(addressInText("Visit us at 500 Main St, Austin, TX 78701.")).toBe(true);
    expect(addressInText("1200 N. Lamar Blvd., Suite 4, Austin TX 78703")).toBe(true);
    // Years, prices, measures and a town alone are none.
    expect(addressInText("Since 2016. Holzbank 200 x 40 x 45 cm I 300.- CHF. Seit 1994 in 3550 Langnau.")).toBe(false);
    expect(addressInText("Over 500 teams use it in 120 countries.")).toBe(false);
  });

  it("knows the usual forms of phone numbers, not dates, prices or postal codes", () => {
    expect(phoneInText("+41 34 402 12 34")).toBe(true);
    expect(phoneInText("0041 (0)34 402 12 34")).toBe(true);
    expect(phoneInText("Telefon: 030 1234567")).toBe(true);
    expect(phoneInText("T +43 1 234 56 78")).toBe(true);
    expect(phoneInText("Rufen Sie uns an: 034 402 12 34")).toBe(true);
    expect(phoneInText("Call (512) 555-0100 today")).toBe(true);
    expect(phoneInText("512-555-0100")).toBe(true);
    expect(phoneInText("Seit 01.12.2016, 3550 Langnau, CHF 1'250.00, UID CHE-123.456.789, 200 x 40 x 45")).toBe(false);
    expect(phoneInText("Form Builder with AI Automation. 48 million responses collected monthly, 3.5x more data.")).toBe(false);
    expect(contactOf("", [], ["tel:"])).toEqual({ address: false, phone: false });
  });

  it("decodes named and numeric entities", () => {
    expect(decodeEntities("Caf&eacute;? Caf&#233; &#x2713; &amp; &lt;b&gt;")).toBe("Caf&eacute;? Café ✓ & <b>");
  });
});

describe("address checks", () => {
  it("fetches only public addresses: private, local, reserved, test nets, NAT64, 6to4 and mapped forms are refused", () => {
    for (const ip of [
      "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1",
      "198.51.100.1", "203.0.113.9", "192.88.99.1", "::1", "fd00::1", "fe80::1", "fec0::1", "::ffff:10.0.0.1", "::127.0.0.1",
      "64:ff9b::a9fe:a9fe", "2002:a9fe:a9fe::1", "100::1", "2001:db8::1", "not an address", "",
    ]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
  });

  it("refuses on any DNS error (closed on failure), also an unknown error code", async () => {
    dnsLookup.impl = async () => {
      throw Object.assign(new Error("odd failure"), { code: "ESOMETHINGNEW" });
    };
    expect(await defaultResolve("acme-tools.com")).toEqual([]);
    dnsLookup.impl = async () => {
      throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
    };
    expect(await defaultResolve("acme-tools.com")).toEqual([]);
    dnsLookup.impl = async () => [{ address: "93.184.216.34", family: 4 }];
    expect(await defaultResolve("acme-tools.com")).toEqual(["93.184.216.34"]);
  });

  it("blocks host names that must never be fetched", () => {
    for (const host of ["localhost", "printer.local", "db.internal", "10.0.0.1", "[::1]", "intranet", "router.home.arpa"]) expect(isBlockedHostName(host), host).toBe(true);
    expect(isBlockedHostName("acme-tools.com")).toBe(false);
  });
});

describe("readHomepage", () => {
  it("reads the homepage over https", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => html(PAGE));
    const page = await readHomepage("acme-tools.com", { fetch: fetchFn, resolve: publicDns });
    expect(page?.title).toContain("Acme Tools");
    expect(fetchFn.mock.calls[0]?.[0]).toBe("https://acme-tools.com/");
    expect(fetchFn.mock.calls[0]?.[1]?.redirect).toBe("manual");
  });

  it("follows a redirect to a public host but refuses one to a private address or another scheme", async () => {
    const ok = vi.fn<typeof fetch>().mockResolvedValueOnce(html("", "text/html", 301, { Location: "https://www.acme-tools.com/en" })).mockResolvedValueOnce(html(PAGE));
    expect((await readHomepage("acme-tools.com", { fetch: ok, resolve: publicDns }))?.url).toBe("https://www.acme-tools.com/en");

    const toPrivate = vi.fn<typeof fetch>().mockResolvedValue(html("", "text/html", 302, { Location: "http://169.254.169.254/latest/meta-data" }));
    expect(await readHomepage("acme-tools.com", { fetch: toPrivate, resolve: publicDns })).toBeNull();
    expect(toPrivate).toHaveBeenCalledTimes(1); // refused at the redirect, nothing else is tried
    const toFile = vi.fn<typeof fetch>().mockResolvedValue(html("", "text/html", 302, { Location: "file:///etc/passwd" }));
    expect(await readHomepage("acme-tools.com", { fetch: toFile, resolve: publicDns })).toBeNull();
  });

  it("does not fetch at all when DNS points to a private address, finds nothing or fails", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => html(PAGE));
    expect(await readHomepage("acme-tools.com", { fetch: fetchFn, resolve: async () => ["10.0.0.5"] })).toBeNull();
    expect(await readHomepage("acme-tools.com", { fetch: fetchFn, resolve: async () => ["93.184.216.34", "64:ff9b::a9fe:a9fe"] })).toBeNull();
    expect(await readHomepage("acme-tools.com", { fetch: fetchFn, resolve: async () => [] })).toBeNull();
    expect(await readHomepage("acme-tools.com", { fetch: fetchFn, resolve: async () => Promise.reject(new Error("SERVFAIL")) })).toBeNull();
    expect(await readHomepage("acme-tools.com", { fetch: fetchFn, resolve: async () => null as unknown as string[] })).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("falls back to http, ignores non-HTML and never throws", async () => {
    const fallback = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("tls")).mockResolvedValueOnce(html(PAGE));
    expect((await readHomepage("acme-tools.com", { fetch: fallback, resolve: publicDns }))?.url).toBe("http://acme-tools.com/");
    const pdf = vi.fn<typeof fetch>(async () => html("%PDF", "application/pdf"));
    expect(await readHomepage("acme-tools.com", { fetch: pdf, resolve: publicDns })).toBeNull();
  });

  it("tries https with www. last, for sites that only answer there", async () => {
    const onlyWww = async (host: string) => (host.startsWith("www.") ? ["93.184.216.34"] : []);
    const fetchFn = vi.fn<typeof fetch>(async () => html(PAGE));
    const page = await readHomepage("acme-tools.com", { fetch: fetchFn, resolve: onlyWww });
    expect(page?.url).toBe("https://www.acme-tools.com/");
    expect(fetchFn.mock.calls.map((call) => call[0])).toEqual(["https://www.acme-tools.com/"]);
    // A domain that already starts with www. is not tried twice
    const www = vi.fn<typeof fetch>(async () => html(PAGE));
    expect(await readHomepage("www.acme-tools.com", { fetch: www, resolve: async () => [] })).toBeNull();
    expect(www).not.toHaveBeenCalled();
  });

  it("reads at most maxBytes of a large page", async () => {
    const big = `<html><head><title>Big</title></head><body>${"<p>x</p>".repeat(100_000)}<h1>Too late</h1></body></html>`;
    const page = await readHomepage("acme-tools.com", { fetch: vi.fn<typeof fetch>(async () => html(big)), resolve: publicDns, maxBytes: 5_000 });
    expect(page?.title).toBe("Big");
    expect(page?.headings).toEqual([]);
  });

  it("reads the title and description a site streams after a megabyte of body (round 9)", async () => {
    // Like a big product site on 2026-12-02: in one response the head came at byte 43'000, in the next at byte 959'000.
    const late = `<html><body>${"<div>Loading the app shell</div>".repeat(30_000)}<title>Acme Tools - Project tracking</title><meta name="description" content="Plan and track projects."></body></html>`;
    expect(late.length).toBeGreaterThan(900_000);
    const page = await readHomepage("acme-tools.com", { fetch: vi.fn<typeof fetch>(async () => html(late)), resolve: publicDns });
    expect(page?.title).toBe("Acme Tools - Project tracking");
    expect(page?.description).toBe("Plan and track projects.");
  });

  it("keeps up to 2000 characters of the visible text", () => {
    const long = `<html><body><main><p>${"Betten und Tische nach Mass. ".repeat(200)}</p></main></body></html>`;
    const text = parsePage(long, "https://x.com/").text ?? "";
    expect(text.length).toBe(2000);
    expect(text.endsWith("…")).toBe(true);
  });
});

describe("robots.txt", () => {
  /** A site whose homepage is PAGE and whose robots.txt answers with `robots`. */
  const site = (robots: () => Response | Promise<Response>) =>
    vi.fn<typeof fetch>(async (input) => (String(input).endsWith("/robots.txt") ? robots() : html(PAGE)));
  const read = (fetchFn: typeof fetch, more: Parameters<typeof readHomepage>[1] = {}) => readHomepage("acme-tools.com", { fetch: fetchFn, resolve: publicDns, robots: true, ...more });

  it("reads robots.txt of the host that served the page and lists the AI robots it blocks", async () => {
    const fetchFn = site(() => html("User-agent: *\nDisallow: /admin/\n\nUser-agent: GPTBot\nUser-agent: PerplexityBot\nDisallow: /", "text/plain"));
    const page = await read(fetchFn);
    expect(page?.title).toContain("Acme Tools");
    expect(page?.blockedBots).toEqual(["GPTBot", "PerplexityBot"]);
    expect(fetchFn.mock.calls.map((call) => call[0])).toEqual(["https://acme-tools.com/", "https://acme-tools.com/robots.txt"]);
    expect(fetchFn.mock.calls[1]?.[1]?.headers).toMatchObject({ Accept: expect.stringContaining("text/plain") });
    expect(fetchFn.mock.calls[1]?.[1]?.redirect).toBe("manual");
  });

  it("says none for an empty file and for 404 or 410, unknown for any other answer", async () => {
    expect((await read(site(() => html("", "text/plain"))))?.blockedBots).toEqual([]);
    expect((await read(site(() => html("not found", "text/html", 404))))?.blockedBots).toEqual([]);
    expect((await read(site(() => html("gone", "text/plain", 410))))?.blockedBots).toEqual([]);
    expect((await read(site(() => html("error", "text/plain", 500))))?.blockedBots).toBeUndefined();
    expect((await read(site(() => html("forbidden", "text/plain", 403))))?.blockedBots).toBeUndefined();
    // A site that answers every address with its homepage has no robots.txt to read.
    expect((await read(site(() => html(PAGE))))?.blockedBots).toBeUndefined();
    // Too large to judge: the groups after the cut could block a robot.
    expect((await read(site(() => html(`User-agent: *\nAllow: /\n${"# filler line\n".repeat(12_000)}`, "text/plain"))))?.blockedBots).toBeUndefined();
    expect((await read(site(() => Promise.reject(new Error("reset")))))?.blockedBots).toBeUndefined();
  });

  it("reads robots.txt only when asked", async () => {
    const fetchFn = site(() => html("User-agent: GPTBot\nDisallow: /", "text/plain"));
    const page = await readHomepage("acme-tools.com", { fetch: fetchFn, resolve: publicDns });
    expect(page?.blockedBots).toBeUndefined();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("follows the page to its final host and follows a redirect of robots.txt, refusing a private address", async () => {
    const moved = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "https://acme-tools.com/") return html("", "text/html", 301, { Location: "https://www.acme-tools.com/" });
      if (url === "https://www.acme-tools.com/robots.txt") return html("", "text/plain", 301, { Location: "/robots-live.txt" });
      if (url === "https://www.acme-tools.com/robots-live.txt") return html("User-agent: ClaudeBot\nDisallow: /", "text/plain");
      return html(PAGE);
    });
    expect((await read(moved))?.blockedBots).toEqual(["ClaudeBot"]);
    expect(moved.mock.calls.map((call) => call[0])).toEqual(["https://acme-tools.com/", "https://www.acme-tools.com/", "https://www.acme-tools.com/robots.txt", "https://www.acme-tools.com/robots-live.txt"]);

    const toPrivate = site(() => html("", "text/plain", 302, { Location: "http://169.254.169.254/robots.txt" }));
    expect((await read(toPrivate))?.blockedBots).toBeUndefined();
    expect(toPrivate).toHaveBeenCalledTimes(2);
  });

  it("gives up on a slow robots.txt after its own time limit and keeps the page", async () => {
    const slow = vi.fn<typeof fetch>(async (input, init) => {
      if (!String(input).endsWith("/robots.txt")) return html(PAGE);
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    });
    const start = performance.now();
    const page = await read(slow, { robotsTimeoutMs: 100 });
    expect(page?.title).toContain("Acme Tools");
    expect(page?.blockedBots).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe("linear parsing", () => {
  const SIZE = 200 * 1024;
  const fill = (unit: string) => unit.repeat(Math.ceil(SIZE / unit.length)).slice(0, SIZE);
  // The seven pages of the security review (up to 24 s each before), and more of the same kind. Each under 200 ms.
  const cases: Record<string, string> = {
    normal: `<html><head><title>Acme</title></head><body>${fill("<p>Hello world, 8001 Zürich.</p>")}</body></html>`,
    "unclosed <svg": fill("<svg "),
    "unclosed <script": fill("<script "),
    "unclosed <!--": fill("<!--"),
    "unclosed <meta": fill("<meta "),
    "unclosed <h1>": fill("<h1>"),
    "unclosed <nav": `<body>${fill("<nav ")}`,
    "unclosed ld+json": fill('<script type="application/ld+json">'),
    "unclosed <title>": fill("<title>"),
    "unclosed <main>": `<body>${fill("<main>")}`,
    "unclosed <body": fill("<body "),
    "only <": fill("<"),
    "open quotes in meta": fill('<meta content="x>'),
    "entities without end": fill("&aaaaaaaaaaaaaaaaaaaaaaaa"),
    "headings nested": fill("<h1><h2>a</h2>"),
    "digits and capitals": `<body>${fill("1234 Ab ")}</body>`,
  };
  for (const [name, page] of Object.entries(cases)) {
    it(`parses ${name} (200 KB) in under 200 ms`, () => {
      const start = performance.now();
      parsePage(page, "https://x.com/");
      expect(performance.now() - start).toBeLessThan(200);
    });
  }

  it("parses every one of them at 2 MB, the read limit since round 9, in under 1 s", () => {
    const big = 2 * 1024 * 1024;
    for (const page of Object.values(cases)) {
      const start = performance.now();
      parsePage(page.repeat(Math.ceil(big / page.length)).slice(0, big), "https://x.com/");
      expect(performance.now() - start).toBeLessThan(1000);
    }
  });

  it("still reads what it read before: closed elements, attributes in any quoting, text with a lone <", () => {
    const page = parsePage(
      `<HTML LANG='de-CH'><head><META NAME=description CONTENT="Möbel &amp; mehr"><meta property="og:site_name" content='Holz AG'>
<title>Holz AG</title></head><body><h1>Tische <b>nach</b> Mass</h1><main><p>5 < 7 und 3550 Langnau im Emmental.</p></main></body></HTML>`,
      "https://holz.ch/",
    );
    expect(page).toMatchObject({ title: "Holz AG", description: "Möbel & mehr", siteName: "Holz AG", headings: ["Tische nach Mass"], lang: "de-CH", places: ["3550 Langnau im Emmental"] });
    expect(page.text).toBe("5 < 7 und 3550 Langnau im Emmental.");
    expect(stripTags("a <b>bold</b> c <unclosed")).toBe("a  bold  c ");
    expect(attributes(`<meta name="x" content='a "b"' data-flag lang=de>`)).toEqual(new Map([["name", "x"], ["content", 'a "b"'], ["data-flag", ""], ["lang", "de"]]));
  });
});

describe("bound connection (local server, nothing leaves the machine)", () => {
  let server: Server;
  let port = 0;
  let connections = 0;
  const hits: string[] = [];
  const BOMB = gzipSync(`<html><head><title>Bomb</title></head><body>${"<p>aaaaaaaa</p>".repeat(1_500_000)}</body></html>`);
  const handler = (req: IncomingMessage, res: ServerResponse) => {
    const host = (req.headers.host ?? "").split(":")[0] ?? "";
    hits.push(`${host}${req.url}`);
    const page = (title: string) => `<html><head><title>${title}</title></head><body><h1>${title}</h1></body></html>`;
    if (req.url === "/robots.txt") {
      if (host === "robots-tools.com") res.writeHead(200, { "Content-Type": "text/plain" }).end("User-agent: OAI-SearchBot\nDisallow: /\n");
      else if (host === "slowrobots-tools.com") res.writeHead(200, { "Content-Type": "text/plain" }).write("User-agent: *\n");
      else res.writeHead(404).end();
    } else if (host === "redirect-tools.com") {
      res.writeHead(302, { Location: `http://next-tools.com:${port}/` }).end();
    } else if (host === "gzip-tools.com") {
      res.writeHead(200, { "Content-Type": "text/html", "Content-Encoding": "gzip" }).end(gzipSync(page("Zipped")));
    } else if (host === "bomb-tools.com") {
      res.writeHead(200, { "Content-Type": "text/html", "Content-Encoding": "gzip" }).end(BOMB);
    } else if (host === "slow-tools.com") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.write("<html><head><title>Slow");
    } else {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page(host === "next-tools.com" ? "Next" : "Local Acme"));
    }
  };

  beforeAll(async () => {
    server = createServer(handler);
    server.on("connection", () => {
      connections += 1;
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address();
    port = typeof address === "object" && address ? address.port : 0;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  });

  /** A resolver that answers 127.0.0.1 and counts its calls; the test treats 127.0.0.1 as public, nothing else. */
  const local = (answers: Record<string, string[]> = {}) => {
    const calls: string[] = [];
    const resolve = async (host: string) => {
      calls.push(host);
      return answers[host] ?? ["127.0.0.1"];
    };
    return { calls, options: { resolve, addressAllowed: (a: string) => a === "127.0.0.1", ports: [port] } };
  };

  it("reads a page over its own connection: exactly one resolution per connection, to the address that was checked", async () => {
    const before = connections;
    const dns = local();
    const page = await readHomepage(`acme-tools.com:${port}`, dns.options);
    expect(page?.title).toBe("Local Acme");
    // https was tried first (the local server speaks no TLS), then http: two connections, two resolutions, no other.
    expect(dns.calls).toEqual(["acme-tools.com", "acme-tools.com"]);
    expect(connections - before).toBe(dns.calls.length);
  });

  it("checks the address again after a redirect, on the connection that is used (rebinding to a private address is refused)", async () => {
    hits.length = 0;
    const before = connections;
    // next-tools.com now answers with an address that is not allowed, as a rebinding DNS server would.
    const dns = local({ "next-tools.com": ["127.0.0.2"] });
    expect(await readHomepage(`redirect-tools.com:${port}`, dns.options)).toBeNull();
    expect(hits).toEqual(["redirect-tools.com/"]);
    expect(dns.calls).toEqual(["redirect-tools.com", "redirect-tools.com", "next-tools.com"]);
    expect(connections - before).toBe(2);
    // With both answers allowed the redirect is followed.
    const open = local();
    expect((await readHomepage(`redirect-tools.com:${port}`, open.options))?.title).toBe("Next");
  });

  it("never connects when the name resolves to a private address, to nothing, or DNS fails", async () => {
    const before = connections;
    // The default check: 127.0.0.1 is not public.
    expect(await readHomepage(`acme-tools.com:${port}`, { resolve: async () => ["127.0.0.1"], ports: [port] })).toBeNull();
    expect(await readHomepage(`acme-tools.com:${port}`, { resolve: async () => [], ports: [port], addressAllowed: () => true })).toBeNull();
    expect(await readHomepage(`acme-tools.com:${port}`, { resolve: async () => Promise.reject(new Error("SERVFAIL")), ports: [port], addressAllowed: () => true })).toBeNull();
    expect(connections - before).toBe(0);
  });

  it("hands the socket exactly the checked addresses, in both lookup forms", async () => {
    const lookup = boundLookup(async () => ["127.0.0.1", "::1"], () => true);
    const all = await new Promise<unknown>((done) => lookup("acme-tools.com", { all: true }, (_e: unknown, list: unknown) => done(list)));
    expect(all).toEqual([{ address: "127.0.0.1", family: 4 }, { address: "::1", family: 6 }]);
    const one = await new Promise<unknown[]>((done) => lookup("acme-tools.com", { family: 6 }, (...args: unknown[]) => done(args)));
    expect(one).toEqual([null, "::1", 6]);
    const refused = boundLookup(async () => ["127.0.0.1", "10.0.0.1"], (a) => a === "127.0.0.1");
    const error = await new Promise<unknown>((done) => refused("acme-tools.com", {}, (e: unknown) => done(e)));
    expect((error as { code?: string }).code).toBe("ESEENSTAT_REFUSED");
  });

  it("reads robots.txt over its own bound connection, checking the address again, and gives up on a slow one", async () => {
    hits.length = 0;
    const dns = local();
    const page = await readHomepage(`robots-tools.com:${port}`, { ...dns.options, robots: true });
    expect(page?.blockedBots).toEqual(["OAI-SearchBot"]);
    expect(hits).toEqual(["robots-tools.com/", "robots-tools.com/robots.txt"]);
    // https (the local server speaks no TLS) and http for the page, then robots.txt: one resolution per connection.
    expect(dns.calls).toEqual(["robots-tools.com", "robots-tools.com", "robots-tools.com"]);

    // By the time robots.txt is read the name points to an address that is not allowed: refused, unknown, the page stays.
    let n = 0;
    const rebinding = { resolve: async () => (n++ < 2 ? ["127.0.0.1"] : ["127.0.0.2"]), addressAllowed: (a: string) => a === "127.0.0.1", ports: [port] };
    hits.length = 0;
    const rebound = await readHomepage(`robots-tools.com:${port}`, { ...rebinding, robots: true });
    expect(rebound?.title).toBe("Local Acme");
    expect(rebound?.blockedBots).toBeUndefined();
    expect(hits).toEqual(["robots-tools.com/"]);

    // No robots.txt: none blocked. One that never ends: unknown.
    expect((await readHomepage(`acme-tools.com:${port}`, { ...local().options, robots: true }))?.blockedBots).toEqual([]);
    const slow = await readHomepage(`slowrobots-tools.com:${port}`, { ...local().options, robots: true, robotsTimeoutMs: 300 });
    expect(slow?.title).toBe("Local Acme");
    expect(slow?.blockedBots).toBeUndefined();
  });

  it("decompresses gzip, stops a gzip bomb at the byte limit, and gives up on a slow page", async () => {
    expect((await readHomepage(`gzip-tools.com:${port}`, local().options))?.title).toBe("Zipped");
    const start = performance.now();
    const bomb = await readHomepage(`bomb-tools.com:${port}`, { ...local().options, maxBytes: 50_000 });
    expect(bomb?.title).toBe("Bomb");
    expect(performance.now() - start).toBeLessThan(3000);
    const slow = await readHomepage(`slow-tools.com:${port}`, { ...local().options, timeoutMs: 300 });
    expect(slow).toBeNull();
  });
});
