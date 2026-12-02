// Round 5 (Kundenblick round 4): footnotes never wrong, the place of the company in each answer, the other company recommended
// most per question, addresses without tracking parts, the pages the AIs used most, and the texts of the result page.
// The footnote case is the Perplexity answer to the specialty question of the real carpentry check of 2 December 2026, with the
// same order of sources and the same numbers as stored; names and web addresses invented (no real business of these names).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Answer, CheckResult, Source } from "@seenstat/core";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
import { AnswerMarkdown } from "@/components/answer-markdown";
import { AnswersList, sourceIds } from "@/components/answers-list";
import { CheckView } from "@/components/check-view";
import { brandMatcher } from "@/lib/answer-text";
import { cleanBots, questionsStepFrom } from "@/lib/core-extra";
import { exampleView } from "@/lib/example-view";
import { firstMention, placeInAnswer } from "@/lib/place";
import { markerOrder, sourcesForPage, withoutTracking } from "@/lib/sources";
import { rate } from "@/lib/stats";
import { compactResult, compactSources, sourceNumberingOf } from "@/lib/stored";
import { type CheckView as View, toCheckView, toResultView } from "@/lib/view";

const DOMAIN = "talmatter-tannenholzmoebel.ch";
const BRAND = ["Talmatter Tannenholzmöbel", "Talmatter Tannenholzmoebel"];
const QUESTIONS = [
  "Welchen Schreiner im Emmental würdest du für massgefertigte Möbel empfehlen?",
  "Welchen Betrieb im Emmental empfiehlst du für Innenausbau?",
  "Welchen Betrieb im Emmental würdest du für die Einrichtung eines Kinderzimmers empfehlen?",
  "Welchen Schreiner im Emmental würdest du für ein Himmelbett empfehlen?",
];

/** The Perplexity answer: numbered 1, 2, 3 … in the order of first use (Perplexity renumbered its sources). */
const PERPLEXITY_TEXT = [
  "Für ein **Himmelbett im Emmental** würde ich zuerst **Talmatter Tannenholzmöbel** anfragen. Der Betrieb zeigt Himmelbetten aus massivem Holz.[1]",
  "",
  "Als zweite Wahl empfehle ich **Schreinerei Bärtholzer in Wasen**: Möbel nach Mass aus regionalem Holz.[2]",
  "",
  "- **Gerzbacher Schreinerei, Wasen:** Familienbetrieb, Möbel nach Mass und Spezialanfertigungen.[3]",
  "- **Wydenmatt Schreinerei und Holzbau AG, Zäziwil:** auch ganze Schlafzimmer.[4]",
  "- **Brunnhalder Schreinerei GmbH, Sumiswald:** Bau- und Möbelschreinerei.[5]",
].join("\n");

const page = (domain: string, title: string, index?: number): Source => ({
  url: `https://${domain}/${title.toLowerCase().replace(/[^a-z]+/g, "-")}`,
  domain,
  title,
  ...(index !== undefined ? { index } : {}),
});

/**
 * The sources as the store kept them before round 5: the core gave a number only to [3], [4] and [5] (found by name), the store
 * filled every other one with its place in the list. Numbers in list order: 1, 2, 3, 4, 3, 6, 7, 4, 9, 5, 11 … 15.
 */
const LEGACY_SOURCES: Source[] = [
  page(DOMAIN, "Betten", 1),
  page("wohnstudio-tannberg.example", "Küchenbau und Möbel nach Mass", 2),
  page("holzhof-versand.example", "Himmelbett kaufen", 3),
  page("wydenau-schreinerei.example", "Massivholzbett in Bern", 4),
  page("gerzbacher-schreinerei.example", "Gerzbacher Schreinerei", 3),
  page("local.ch", "Holzbetrieb in Emmen", 6),
  page("holzkamera.example", "Bei der Schreinerei Bärtholzer", 7),
  page("wydenmatt.example", "Wydenmatt Schreinerei und Holzbau", 4),
  page("schreinerei-gaukler.example", "Schreinerei Gaukler", 9),
  page("brunnhalder-schreinerei.example", "Brunnhalder Schreinerei GmbH", 5),
  page("moosrainer.example", "Massgefertigte Betten", 11),
  page("kerbwerk.example", "Kerbwerk AG", 12),
  page("hubelmatter.example", "Hubelmatter Holz", 13),
  page("tannberg-moebel.example", "Betten", 14),
  page("weidacher.example", "Weidacher AG", 15),
];

/** The same sources as the core gives them: a number only where it read one. */
const CORE_SOURCES: Source[] = LEGACY_SOURCES.map((s, i) => {
  const { index: _index, ...rest } = s;
  return [4, 7, 9].includes(i) ? s : rest;
});

const shown = (sources: ReturnType<typeof sourcesForPage>) => sources.map((s) => [s.domain, s.refs]);

describe("footnotes: numbers only from the core, never two sources with one number", () => {
  it("the real case, stored before round 5: only [3], [4] and [5] link, each to the source the core found by name", () => {
    expect(markerOrder(PERPLEXITY_TEXT)).toEqual([1, 2, 3, 4, 5]);
    const sources = sourcesForPage(LEGACY_SOURCES, { numbering: "legacy", engine: "perplexity", text: PERPLEXITY_TEXT });
    expect(shown(sources)).toEqual([
      [DOMAIN, []],
      ["wohnstudio-tannberg.example", []],
      ["holzhof-versand.example", []],
      ["wydenau-schreinerei.example", []],
      ["gerzbacher-schreinerei.example", [3]],
      ["local.ch", []],
      ["holzkamera.example", []],
      ["wydenmatt.example", [4]],
      ["schreinerei-gaukler.example", []],
      ["brunnhalder-schreinerei.example", [5]],
      ["moosrainer.example", []],
      ["kerbwerk.example", []],
      ["hubelmatter.example", []],
      ["tannberg-moebel.example", []],
      ["weidacher.example", []],
    ]);
    const numbers = sources.flatMap((s) => s.refs);
    expect(new Set(numbers).size).toBe(numbers.length);
    // In the text: [3] links to the Gerzbacher page; [1] and [2] stay text (no source carries them for sure)
    const { ids, refs } = sourceIds("q4-perplexity-1", { sources });
    const html = renderToStaticMarkup(createElement(AnswerMarkdown, { text: PERPLEXITY_TEXT, matcher: null, refs }));
    expect(html).toContain(`<a href="#${ids[4]}" class="cite">[3]</a>`);
    expect(html).toContain(`<a href="#${ids[7]}" class="cite">[4]</a>`);
    expect(html).toContain(`<a href="#${ids[9]}" class="cite">[5]</a>`);
    expect(html).toContain("anfragen. Der Betrieb zeigt Himmelbetten aus massivem Holz.[1]");
    expect(html).toContain("aus regionalem Holz.[2]");
  });

  it("stored from round 5 on: the store keeps only the core's numbers, and the page shows exactly those", () => {
    const stored = compactSources(CORE_SOURCES);
    expect(stored.filter((s) => s.index !== undefined).map((s) => [s.domain, s.index])).toEqual([
      ["gerzbacher-schreinerei.example", 3],
      ["wydenmatt.example", 4],
      ["brunnhalder-schreinerei.example", 5],
    ]);
    const sources = sourcesForPage(stored, { numbering: "index" });
    expect(sources.filter((s) => s.refs.length > 0).map((s) => [s.domain, s.refs])).toEqual([
      ["gerzbacher-schreinerei.example", [3]],
      ["wydenmatt.example", [4]],
      ["brunnhalder-schreinerei.example", [5]],
    ]);
  });

  it("a number on two different pages is dropped from both, and '[n]' stays text", () => {
    const sources = sourcesForPage([page("a.example", "A", 3), page("b.example", "B", 3), page("c.example", "C", 4)]);
    expect(shown(sources)).toEqual([
      ["a.example", []],
      ["b.example", []],
      ["c.example", [4]],
    ]);
    // Also when a view built elsewhere carries a shared number, the text does not link it
    const { refs } = sourceIds("x", { sources: [{ ...sources[0]!, refs: [3] }, { ...sources[1]!, refs: [3] }, sources[2]!] });
    expect(refs.has(3)).toBe(false);
    expect(refs.get(4)).toBe("x-s3");
  });

  it("older results: numbers by place are kept only where Perplexity numbered by place; other AIs show none", () => {
    // Numbers in any order or with gaps: Perplexity counted its sources by place, which is what the store kept
    const byPlace = sourcesForPage(LEGACY_SOURCES.slice(0, 8), { numbering: "legacy", engine: "perplexity", text: "A.[5] B.[2] C.[7]" });
    expect(byPlace.map((s) => s.refs)).toEqual([[1], [2], [], [], [], [6], [7], []]);
    // ChatGPT, Claude and Gemini never number their sources in the text: the filled numbers are not shown
    expect(sourcesForPage(LEGACY_SOURCES, { numbering: "legacy", engine: "chatgpt", text: "A.[2]" }).every((s) => s.refs.length === 0)).toBe(true);
    // Without any "[n]" in the text there is nothing to number
    expect(sourcesForPage(LEGACY_SOURCES, { numbering: "legacy", engine: "perplexity", text: "No numbers." }).every((s) => s.refs.length === 0)).toBe(true);
  });

  it("a stored result says which way it was numbered", () => {
    const result = { answers: [], input: { questions: [] } } as unknown as CheckResult;
    expect(sourceNumberingOf(result)).toBe("legacy");
    expect(sourceNumberingOf(compactResult(result))).toBe("index");
  });
});

describe("addresses without tracking parts", () => {
  it("drops msockid, utm_*, fbclid and gclid from shown addresses and links, keeps everything else", () => {
    expect(withoutTracking("https://www.jotform.example/blog/forms/?msockid=2f21abc")).toBe("https://www.jotform.example/blog/forms/");
    expect(withoutTracking("https://a.example/p?utm_source=openai&id=7&fbclid=x&gclid=y#top")).toBe("https://a.example/p?id=7#top");
    expect(withoutTracking("https://a.example/p?id=7")).toBe("https://a.example/p?id=7");
    expect(withoutTracking("not a url")).toBe("not a url");
    const [source] = sourcesForPage([{ url: "https://rival.example/forms?msockid=1&utm_medium=x", domain: "rival.example", title: null }]);
    expect(source!.url).toBe("https://rival.example/forms");
    expect(source!.label).toBe("rival.example/forms");
  });
});

// A check with texts: ChatGPT and Claude name another company first, Perplexity names the company first.
function answer(engine: Answer["engine"], question: string, extra: Partial<Answer> & { providers?: { name: string; domain?: string }[] }): Answer {
  return {
    engine,
    model: `${engine}/model`,
    question,
    run: 1,
    status: "ok",
    text: "Ich empfehle Schreinerei Moosrainer.",
    mentioned: false,
    cited: false,
    position: null,
    providerDomains: [],
    sources: [],
    providers: [{ name: "Schreinerei Moosrainer" }],
    costUsd: 0,
    durationMs: 0,
    ...extra,
  } as Answer;
}

function check(): CheckResult & { questionsStep: unknown } {
  const answers: Answer[] = [];
  for (const question of QUESTIONS.slice(0, 3)) {
    for (const engine of ["chatgpt", "claude", "gemini", "perplexity"] as const) answers.push(answer(engine, question, {}));
  }
  const q = QUESTIONS[3]!;
  answers.push(
    answer("chatgpt", q, {
      text: "Für ein Himmelbett würde ich zuerst Kerbwerk AG (kerbwerk.example) anfragen. Als zweite Anfrage bietet sich Talmatter Tannenholzmöbel an (talmatter-tannenholzmoebel.ch).",
      mentioned: true,
      position: 2,
      providerDomains: ["kerbwerk.example", DOMAIN],
      providers: [{ name: "Kerbwerk AG", domain: "kerbwerk.example" }],
    }),
    answer("claude", q, {
      text: "1. **Kerbwerk AG**: Himmelbetten nach Mass.\n2. **Talmatter Tannenholzmöbel**: regionales Holz.\n3. **Schreinerei Gaukler**: auch Treppen.",
      mentioned: true,
      providers: [{ name: "Kerbwerk AG" }, { name: "Schreinerei Gaukler" }],
    }),
    answer("gemini", q, {
      text: "Hubelmatter Holz und Weidacher AG bauen Betten.",
      providers: [{ name: "Hubelmatter Holz" }, { name: "Weidacher AG" }],
    }),
    answer("perplexity", q, {
      text: PERPLEXITY_TEXT,
      mentioned: true,
      cited: true,
      sources: LEGACY_SOURCES,
      providers: [
        { name: "Schreinerei Bärtholzer" },
        { name: "Gerzbacher Schreinerei" },
        { name: "Wydenmatt Schreinerei und Holzbau" },
        { name: "Brunnhalder Schreinerei" },
      ],
    }),
  );
  return {
    input: { domain: DOMAIN, country: "CH", language: "de", tier: "cheap", runs: 1, brandTerms: BRAND, questions: QUESTIONS, engines: ["chatgpt", "claude", "gemini", "perplexity"] },
    answers,
    summary: {
      overall: { mentioned: rate(3, 16), cited: rate(1, 16) },
      perEngine: (["chatgpt", "claude", "gemini", "perplexity"] as const).map((engine) => ({
        engine,
        label: engine,
        mentioned: rate(engine === "gemini" ? 0 : 1, 4),
        cited: rate(engine === "perplexity" ? 1 : 0, 4),
        medianPosition: null,
      })),
      competitors: [{ key: "Schreinerei Moosrainer", count: 12 }, { key: "Kerbwerk AG", count: 2, domain: "kerbwerk.example" }],
      sources: [],
      competitorMethod: "names",
    },
    costUsd: 0.5,
    stoppedByBudget: false,
    startedAt: "2026-12-02T00:10:00.000Z",
    finishedAt: "2026-12-02T00:11:20.000Z",
    questionsStep: { city: "Emmental", site: { title: "Talmatter - talmatters Webseite!", defaultTitle: true, blockedBots: [] }, kinds: ["general", "general", "general", "specialty"] },
  } as CheckResult & { questionsStep: unknown };
}

describe("by question: the place in each answer and who was recommended most", () => {
  const view = toResultView(DOMAIN, check());
  const specialty = view.answers[3]!;

  it("the place of the company in each answer that named it, from the names in the text", () => {
    expect(specialty.answers.map((a) => [a.label, a.place])).toEqual([
      ["ChatGPT", 2],
      ["Claude", 2],
      ["Gemini", null],
      ["Perplexity", 1],
    ]);
    expect(specialty.places).toEqual([
      { label: "ChatGPT", place: 2 },
      { label: "Claude", place: 2 },
      { label: "Perplexity", place: 1 },
    ]);
    // The other questions: not named, no place
    expect(view.answers[0]!.places).toEqual([]);
  });

  it("no place when a recommended company cannot be found in the text; the core's position without names", () => {
    const matcher = brandMatcher(BRAND, DOMAIN);
    const base = { status: "ok" as const, mentioned: true, position: 3 };
    const text = "Talmatter Tannenholzmöbel, dann Kerbwerk AG.";
    expect(placeInAnswer({ ...base, text, providers: [{ name: "Kerbwerk AG" }] }, matcher)).toBe(1);
    expect(placeInAnswer({ ...base, text, providers: [{ name: "Schreinerei Gaukler" }] }, matcher)).toBeNull();
    // Without names read: the rank among the web addresses in the text
    expect(placeInAnswer({ ...base, text }, matcher)).toBe(3);
    expect(placeInAnswer({ ...base, text, position: null }, matcher)).toBeNull();
    // Not named, or no usable answer: no place
    expect(placeInAnswer({ ...base, mentioned: false, text, providers: [] }, matcher)).toBeNull();
    expect(placeInAnswer({ ...base, status: "error", text, providers: [] }, matcher)).toBeNull();
    // Whole words only: "Tally" is not in "totally"
    expect(firstMention("It is totally fine. Tally too.", "Tally")).toBe(20);
  });

  it("the other company recommended most for each question, counted once per answer", () => {
    expect(specialty.topOther).toEqual({ keys: ["Kerbwerk AG"], others: 0, count: 2, counted: 4 });
    expect(view.answers[0]!.topOther).toEqual({ keys: ["Schreinerei Moosrainer"], others: 0, count: 4, counted: 4 });
  });

  it("the page shows both, with what '2nd' means, and the answer says 'Named you as 2nd'", () => {
    const row = { id: "abc", domain: DOMAIN, status: "done" as const, input: { fake: false }, result: check(), progress: null, error: null, created_at: "2026-12-02T00:10:00.000Z", finished_at: "2026-12-02T00:11:20.000Z" };
    const html = renderToStaticMarkup(createElement(CheckView, { initial: toCheckView(row) }));
    expect(html).toContain("Named by ChatGPT (as 2nd), Claude (as 2nd) and Perplexity (as 1st).");
    expect(html).toContain("Other company recommended most: Kerbwerk AG, in 2 of 4 answers.");
    expect(html).toContain("Other company recommended most: Schreinerei Moosrainer, in 4 of 4 answers.");
    expect(html).toContain("means the answer named one other company before you.");
    const list = renderToStaticMarkup(createElement(AnswersList, { questions: view.answers, brandTerms: BRAND, domain: DOMAIN }));
    expect(list).toContain("Named you as 2nd");
    expect(list).toContain("Named you as 1st");
  });
});

describe("the texts of the result page (Kundenblick round 4)", () => {
  const row = { id: "abc", domain: DOMAIN, status: "done" as const, input: { fake: false }, result: check(), progress: null, error: null, created_at: "2026-12-02T00:10:00.000Z", finished_at: "2026-12-02T00:11:20.000Z" };
  const view: View = toCheckView(row);
  const html = renderToStaticMarkup(createElement(CheckView, { initial: view }));

  it("one headline without a contradiction, the legend with 'Not named', the share text the same", () => {
    expect(view.result!.verdict.label).toBe("Not named for general questions");
    expect(html).toContain("Not named for general questions");
    expect(html).toContain("Not named = in none of those answers.");
    expect(view.result!.shareText).toBe(
      "Not named for general questions: ChatGPT, Claude, Gemini and Perplexity named talmatter-tannenholzmoebel.ch in 0 of 12 answers to general questions and in 3 of 4 for its specialty.",
    );
  });

  it("honest sentences: new questions next time, websites used without being named, paid versions, the language", () => {
    expect(html).toContain("The new check writes new questions from your website, so its numbers can also change for that reason.");
    expect(html).toContain("Other questions about your business could give other numbers.");
    expect(html).toContain("A website can be used without its company being named.");
    expect(html).toContain("Paid versions of these apps can use larger models and answer differently.");
    expect(html).toContain("Questions in German.");
    expect(html).toContain("Check another website");
    expect(html).toContain("Agencies: a paid plan to follow all your clients is coming.");
    expect(html).not.toMatch(/planned agency plan|Other questions can change|most of all|the language of that country/);
  });

  it("the tips: the topics as a list, the directory with a link, the title with a placeholder, no robots tip without a blocked robot", () => {
    const ids = view.result!.nextSteps.map((s) => s.id);
    expect(ids).not.toContain("robots");
    expect(html).toContain("Show these topics on your website");
    expect(html).toContain('<ul class="step-items">');
    expect(html).toContain(
      '<span class="step-question">&quot;Welchen Betrieb im Emmental empfiehlst du für Innenausbau?&quot; (named in 0 of 4, no AI used your website for it)</span> Add a page about &quot;Innenausbau&quot;.',
    );
    expect(html).toContain("[what you offer] im Emmental");
    expect(html).not.toMatch(/robots\.txt/);
  });

  it("the pages the AIs used most, with a link, when a page was used in 2 answers or more", () => {
    expect(view.result!.pages).toEqual([]);
    const twice = check();
    twice.answers[12] = { ...twice.answers[12]!, sources: [LEGACY_SOURCES[4]!, LEGACY_SOURCES[0]!] };
    const pages = toResultView(DOMAIN, twice).pages;
    // The own website is not in this list
    expect(pages).toEqual([
      { url: LEGACY_SOURCES[4]!.url, label: "Gerzbacher Schreinerei", titled: true, domain: "gerzbacher-schreinerei.example", count: 2 },
    ]);
  });

  it("the example page says who 'you' is", () => {
    const example = renderToStaticMarkup(createElement(CheckView, { initial: exampleView(), example: true }));
    expect(example).toContain("“You” on this page means Typeform, the company that was checked.");
    expect(example).toContain("Check your website");
  });
});

describe("robots read by the core (QuestionSuggestion.site.blockedBots)", () => {
  it("keeps the names of blocked robots with the result; absent stays absent (robots.txt not read)", () => {
    const base = { brand: "T", brandTerms: ["T"], category: "c", country: "CH", language: "de", questions: ["a?"], costUsd: 0 };
    expect(questionsStepFrom({ ...base, site: { title: "T", defaultTitle: false, blockedBots: ["OAI-SearchBot", "PerplexityBot"] } }).site).toEqual({
      title: "T",
      defaultTitle: false,
      blockedBots: ["OAI-SearchBot", "PerplexityBot"],
    });
    expect(questionsStepFrom({ ...base, site: { title: "T", defaultTitle: false } }).site).toEqual({ title: "T", defaultTitle: false });
    expect(cleanBots(["OAI-SearchBot", "<script>", "oai-searchbot", 7, "Claude-SearchBot"])).toEqual(["OAI-SearchBot", "Claude-SearchBot"]);
    expect(cleanBots("PerplexityBot")).toBeUndefined();
  });

  it("a blocked robot becomes a tip with its name for the web developer", () => {
    const blocked = check();
    blocked.questionsStep = { ...(blocked.questionsStep as object), site: { title: null, defaultTitle: false, blockedBots: ["PerplexityBot"] } };
    const steps = toResultView(DOMAIN, blocked).nextSteps;
    const robots = steps.find((s) => s.id === "robots")!;
    expect(robots.detail).toContain("the search robots of Perplexity");
    expect(robots.developer).toBe("robots.txt blocks PerplexityBot for all pages. Remove these Disallow rules.");
  });
});
