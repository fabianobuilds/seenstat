import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { citationMarkers, entriesNamed, footnoteNumbers, numberedInOrder } from "./footnotes";
import { fetchAnswer, type AnswerRequest } from "./openrouter";

// Two real Perplexity responses through OpenRouter (2026-12-02), shortened, without key or ids.
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as Record<string, unknown>;
const RENUMBERED = fixture("perplexity-renumbered.json");
const POSITIONS = fixture("perplexity-positions.json");

const KEY = "sk-or-v1-" + "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const perplexity: AnswerRequest = { model: "perplexity/sonar-pro-search", search: "builtin", prompt: "Welchen Schreiner im Emmental würdest du für massgefertigte Möbel empfehlen?" };
const fetchWith = (body: unknown) => vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));

async function sourcesOf(body: unknown, request: AnswerRequest = perplexity) {
  const result = await fetchAnswer(request, { key: KEY, fetch: fetchWith(body), wait: async () => undefined, now: () => 0 });
  if (result.status !== "ok") throw new Error("expected ok");
  return result;
}

const entry = (url: string, title: string | null = null) => ({ url, title });

describe("markers", () => {
  it("finds every [n], and which ones stand alone", () => {
    const markers = citationMarkers("A.[1] B.[2][3] C. [4], [5] D.[6]");
    expect(markers.map((m) => [m.n, m.alone])).toEqual([[1, true], [2, false], [3, false], [4, false], [5, false], [6, true]]);
  });

  it("tells numbers in the order of first use (1, 2, 3 …) from positions (gaps, any order)", () => {
    expect(numberedInOrder(citationMarkers("a[1] b[2] c[1] d[3]"))).toBe(true);
    expect(numberedInOrder(citationMarkers("a[10] b[1][4] c[7]"))).toBe(false);
    expect(numberedInOrder(citationMarkers("a[1] b[3]"))).toBe(false);
    expect(numberedInOrder(citationMarkers("no markers"))).toBe(false);
  });

  it("finds the source a text names: all parts of a company's address, or the name in a directory page's title", () => {
    const entries = [
      entry("https://www.gerzbacher-schreinerei.ch/"),
      entry("https://www.brunnhalder-schreinerei.ch/angebot"),
      entry("https://www.local.ch/de/d/rueegsauschachen/schreinerei-baertholzer", "Schreinerei Bärtholzer GmbH - Rüegsauschachen"),
      entry("https://www.wohnstudiobodenacher.ch/"),
      entry("https://www.ofri.ch/suche", "Suchen Sie Schreinereien in Langnau im Emmental?"),
    ];
    expect(entriesNamed("**Gerzbacher Schreinerei AG, Häusernmoos:** Spezialisiert auf Türen.", entries)).toEqual([0]);
    expect(entriesNamed("Die Schreinerei Bärtholzer GmbH in Rüegsauschachen baut Möbel.", entries)).toEqual([2]);
    expect(entriesNamed("Wohnstudio Bodenacher plant Küchen.", entries)).toEqual([3]);
    // "Schreinerei" alone names none of them.
    expect(entriesNamed("Jede Schreinerei im Emmental baut Möbel.", entries)).toEqual([]);
  });
});

describe("footnoteNumbers", () => {
  it("real answer, renumbered: [1] is Brunnhalder (8th source), [2] Gaukler (12th), [5] Hubelmatter (1st), found by the names in the text", async () => {
    const result = await sourcesOf(RENUMBERED);
    // Every source is kept, 15 of 15.
    expect(result.sources).toHaveLength(15);
    const numbered = result.sources.filter((s) => s.index !== undefined).map((s) => [s.index, s.domain]);
    expect(numbered.sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual([
      [1, "brunnhalder-schreinerei.ch"],
      [2, "schreinerei-gaukler.ch"],
      [3, "wydenmatt-holz.ch"],
      [4, "gerzbacher-schreinerei.ch"],
      [5, "hubelmatter-holzhandwerk.ch"],
    ]);
    // The old reading (position = number) sent [5] to Holvima AG in Emmen, a different company.
    expect(result.sources[4]?.domain).toBe("schreinerei-holvima.ch");
    expect(result.sources[4]?.index).toBeUndefined();
  });

  it("real answer, by position: numbers with gaps and in any order are the positions of the sources", async () => {
    const result = await sourcesOf(POSITIONS);
    expect(result.sources).toHaveLength(15);
    const at = (n: number) => result.sources.find((s) => s.index === n)?.domain;
    expect(at(10)).toBe("holz-kumpel.de");
    expect(at(7)).toBe("die-moebeltueftler.de");
    expect(at(5)).toBe("schreinerei-lindenkamp.de");
    expect(at(2)).toBe("oak-and-owl.com");
    expect(at(1)).toBe("faser-holz.de");
    expect(result.sources.every((s, i) => s.index === i + 1)).toBe(true);
  });

  it("gives no number when the text does not name exactly one source", () => {
    const entries = [entry("https://www.brunnhalder-schreinerei.ch/a"), entry("https://www.brunnhalder-schreinerei.ch/b"), entry("https://blog.example.com/best-carpenters"), entry("https://gaukler-holz.ch/")];
    const text = "Die Brunnhalder Schreinerei baut Tannenholzmöbel.[1]\nEin Überblick über gute Betriebe.[2]\nGaukler Holz und die Brunnhalder Schreinerei sind beide gut.[3]";
    // [1]: two pages of the same site, [2]: no name, [3]: two companies.
    expect(footnoteNumbers(text, entries)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("does not guess from markers that stand together, and keeps an entry claimed by two numbers without either", () => {
    const entries = [entry("https://alpha-holz.ch/"), entry("https://beta-moebel.ch/")];
    expect(footnoteNumbers("Alpha Holz und Beta Möbel sind gut.[1][2]", entries)).toEqual([undefined, undefined]);
    expect(footnoteNumbers("Alpha Holz ist gut.[1]\nAuch Alpha Holz liefert.[2]", entries)).toEqual([undefined, undefined]);
    expect(footnoteNumbers("Alpha Holz ist gut.[1]\nBeta Möbel liefert.[2]", entries)).toEqual([1, 2]);
  });

  it("never matches through a general part of an address: a text about Pollex Forms does not name a survey blog at form.example", () => {
    // As in a real answer (names invented): a blog about survey tools whose address is only "form", the text names a forms product.
    const entries = [
      entry("https://www.lernbrett.com/blog/best-feedback-tools", "8 Best Feedback Tools for Schools"),
      entry("https://form.example/blog/best-survey-tools-for-teachers", "The Best Survey Tools for Teachers"),
      entry("https://www.quellmark.com/best/student-feedback/", "Best Student Feedback Software"),
    ];
    const text = "For most teachers, I'd recommend **Pollex Forms**: it is simple and works on phones.[1]\n\n| Live feedback | **Klangpoll** | Strong for instant polls.[2] |\n\nIn Pollex Forms, names are not recorded unless email collection is on.[1]";
    expect(entriesNamed("I'd recommend Pollex Forms for surveys.", entries)).toEqual([]);
    expect(footnoteNumbers(text, entries)).toEqual([undefined, undefined, undefined]);
    // A form builder of its own name keeps its own word: "Formwerk" names formwerk-app.com, "Forms" alone names neither.
    const own = [entry("https://formwerk-app.com/"), entry("https://form.example/")];
    expect(entriesNamed("Formwerk is a good choice.", own)).toEqual([0]);
    expect(entriesNamed("Use any of the forms.", own)).toEqual([]);
    // A part of its own is a whole word, not the start of a longer one: "Pollex" is not pollexify.com, "Gauklers" is gaukler.ch.
    expect(entriesNamed("Pollex is free.", [entry("https://pollexify.com/")])).toEqual([]);
    expect(entriesNamed("Die Möbel des Gauklers sind gut.", [entry("https://gaukler.ch/")])).toEqual([0]);
  });

  it("gives the number to an address written as one word: FuchsbergRäume is fuchsberg-raeume.ch, the first source", () => {
    // As in a real answer (names invented): umlaut and hyphen in the address, one word in the text.
    const entries = [
      entry("https://www.fuchsberg-raeume.ch/raeume/moebel", "Massmöbel & Einbaumöbel im Emmental und Bern"),
      entry("https://www.kesslerbachag.ch/moebel.html", "Möbel - schreinerei kesslerbach AG, Zollbrück im Emmental"),
      entry("https://metallbau-hornegg.ch/angebot/tische/", "Tische"),
      entry("https://www.talmatter-tannenholzmoebel.ch/", "Talmatter Tannenholzmöbel"),
    ];
    const text = [
      "Für einen **Tisch nach Wunsch im Emmental** empfehle ich **FuchsbergRäume GmbH in Zäziwil**. Die Schreinerei fertigt Tische nach **Grösse, Form und Material**; das Holz stammt teilweise aus der Region.[1]",
      "",
      "- **Metallbau Hornegg, Lützelflüh:** Besonders geeignet für Holz mit Metall.[2]",
      "- **kesslerbach AG, Zollbrück:** Eine klassische Schreinerei für Möbel nach Mass.[3]",
    ].join("\n");
    expect(footnoteNumbers(text, entries)).toEqual([1, 3, 2, undefined]);
    // "Räume" alone or "Fuchsberg" with a longer word names nothing: the whole address or its own part as a word.
    expect(entriesNamed("Schöne Räume aus Holz.", entries)).toEqual([]);
    expect(entriesNamed("Fuchsberg Räume baut Tische.", entries)).toEqual([0]);
  });

  it("takes all places a number stands alone: they must name the same source", () => {
    const entries = [entry("https://alpha-holz.ch/"), entry("https://beta-moebel.ch/")];
    expect(footnoteNumbers("Alpha Holz ist gut.[1]\nBeta Möbel auch.[1]", entries)).toEqual([undefined, undefined]);
    expect(footnoteNumbers("Alpha Holz ist gut.[1]\nIm Emmental.[1]", entries)).toEqual([1, undefined]);
  });

  it("numbers only Perplexity's sources, and only when the text has numbers", async () => {
    const body = { model: "openai/gpt-6-luna", choices: [{ message: { content: "Alpha Holz [1].", annotations: [{ type: "url_citation", url_citation: { url: "https://alpha-holz.ch/", title: null } }] }, finish_reason: "stop" }] };
    const chatgpt = await sourcesOf(body, { ...perplexity, model: "openai/gpt-6-luna", search: "plugin" });
    expect(chatgpt.sources.map((s) => s.index)).toEqual([undefined]);
    const withoutNumbers = await sourcesOf({ ...body, choices: [{ message: { content: "Alpha Holz.", annotations: body.choices[0]?.message.annotations } }] });
    expect(withoutNumbers.sources.map((s) => s.index)).toEqual([undefined]);
  });
});
