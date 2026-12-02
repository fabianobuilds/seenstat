// Round 6 (Kundenblick round 5): the own page that worked as the model, honest words about checking again, a sentence per
// question with the homepage words behind it and how often the own website was used, one badge for "used and not named", a
// place also when the company was named before all others, no "verdict", general and all questions apart, the place in the
// rank, names with a comma in quotes, up to four steps, every directory linked, no small business words for a product.
// A carpentry shop invented for this test (no real business of these names; web addresses under .example).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Answer, CheckResult, Source } from "@seenstat/core";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
import { AnswersList, statusText } from "@/components/answers-list";
import { CheckView, compareText } from "@/components/check-view";
import { brandMatcher } from "@/lib/answer-text";
import { nextSteps, type StepInput } from "@/lib/next-steps";
import { placeInAnswer, wordsOf } from "@/lib/place";
import { rate } from "@/lib/stats";
import { isHomepage, ownPageName, toCheckView, toResultView } from "@/lib/view";

const DOMAIN = "zwirbelmatt-holz.example";
const BRAND = ["Zwirbelmatt Holzwerkstatt"];
const QUESTIONS = [
  "Welchen Schreiner im Emmental empfiehlst du für Möbel nach Mass?",
  "Welchen Schreiner im Emmental empfiehlst du für einen Esstisch?",
  "Welchen Schreiner im Emmental empfiehlst du für eine Sitzbank?",
  "Welchen Schreiner im Emmental empfiehlst du für ein Himmelbett?",
];
const EVIDENCE = ["Möbel nach Mass aus Emmentaler Holz", "Esstische aus Eiche und Esche", "Sitzbänke für Stube und Garten", "Himmelbett mit Nachttisch"];

const GURNIGLER = { name: "Gurnigler, Die Möbelschreiner", domain: "gurnigler.example" };
const LOCHBACH = { name: "Lochbach Holzbau" };
const STAEGLI = { name: "Stägli Schreinerei" };

const BEDS = "https://www.zwirbelmatt-holz.example/produkte/betten/";
const own = (url: string, title: string): Source => ({ url, domain: DOMAIN, title });
const BEDS_PAGE = own(BEDS, "Betten - zwirbelmatt-holzs Webseite!");
const HOME = own(`https://${DOMAIN}/`, "Zwirbelmatt Holzwerkstatt");
const dir = (site: string, path: string): Source => ({ url: `https://www.${site}/${path}`, domain: site, title: `${site} ${path}` });

type Extra = Partial<Answer> & { providers?: { name: string; domain?: string }[] };

function answer(engine: Answer["engine"], question: string, extra: Extra): Answer {
  return {
    engine,
    model: `${engine}/model`,
    question,
    run: 1,
    status: "ok",
    text: "Ich empfehle andere Betriebe.",
    mentioned: false,
    cited: false,
    position: null,
    providerDomains: [],
    sources: [],
    providers: [],
    costUsd: 0,
    durationMs: 0,
    ...extra,
  } as Answer;
}

/** Text that names the providers, so the core's reading and the text agree. */
const names = (...list: { name: string }[]) => `Gute Betriebe: ${list.map((p) => p.name).join("; ")}.`;

function check(): CheckResult & { questionsStep: unknown } {
  const [q1, q2, q3, q4] = QUESTIONS as [string, string, string, string];
  const answers: Answer[] = [
    // 1: not named, own website not used; Gurnigler and Lochbach 3 of 4 each
    answer("chatgpt", q1, { text: names(GURNIGLER, LOCHBACH), providers: [GURNIGLER, LOCHBACH], sources: [dir("marktindex.ch", "a")] }),
    answer("claude", q1, { text: names(GURNIGLER, LOCHBACH, STAEGLI), providers: [GURNIGLER, LOCHBACH, STAEGLI] }),
    answer("gemini", q1, { text: names(GURNIGLER, LOCHBACH), providers: [GURNIGLER, LOCHBACH], sources: [dir("local.ch", "a")] }),
    answer("perplexity", q1, { text: names(STAEGLI), providers: [STAEGLI], sources: [dir("daibau.ch", "a")] }),
    // 2: Claude names the shop before all others; it writes "Stägli" without "Schreinerei". Perplexity read the website, named others
    answer("chatgpt", q2, { text: names(STAEGLI), providers: [STAEGLI] }),
    answer("claude", q2, {
      text: "Für einen Esstisch würde ich zuerst **Zwirbelmatt Holzwerkstatt** anfragen. Danach Stägli in Wasen.",
      mentioned: true,
      providers: [STAEGLI],
    }),
    answer("gemini", q2, { text: names(LOCHBACH), providers: [LOCHBACH] }),
    answer("perplexity", q2, { text: names(LOCHBACH), providers: [LOCHBACH], sources: [HOME, dir("marktindex.ch", "b")] }),
    // 3: not named
    answer("chatgpt", q3, { text: names(GURNIGLER), providers: [GURNIGLER] }),
    answer("claude", q3, { text: names(GURNIGLER), providers: [GURNIGLER] }),
    answer("gemini", q3, { text: names(GURNIGLER), providers: [GURNIGLER] }),
    answer("perplexity", q3, { text: names(LOCHBACH), providers: [LOCHBACH] }),
    // 4: the page about beds, used by two answers that both named the shop first; Gemini named it second from the homepage
    answer("chatgpt", q4, {
      text: "Für ein Himmelbett würde ich zuerst Zwirbelmatt Holzwerkstatt anfragen. Auch Lochbach Holzbau baut Betten.",
      mentioned: true,
      cited: true,
      providers: [LOCHBACH],
      sources: [BEDS_PAGE, dir("local.ch", "b")],
    }),
    answer("claude", q4, {
      text: "1. **Zwirbelmatt Holzwerkstatt**: Himmelbetten.\n2. **Gurnigler, Die Möbelschreiner**: auch Betten.",
      mentioned: true,
      cited: true,
      providers: [GURNIGLER],
      sources: [BEDS_PAGE, dir("daibau.ch", "b")],
    }),
    answer("gemini", q4, {
      text: "Gurnigler, Die Möbelschreiner baut Betten. Zwirbelmatt Holzwerkstatt auch.",
      mentioned: true,
      cited: true,
      providers: [GURNIGLER],
      sources: [HOME],
    }),
    answer("perplexity", q4, { text: names(GURNIGLER), providers: [GURNIGLER] }),
  ];
  return {
    input: { domain: DOMAIN, country: "CH", language: "de", tier: "cheap", runs: 1, brandTerms: BRAND, questions: QUESTIONS, engines: ["chatgpt", "claude", "gemini", "perplexity"] },
    answers,
    summary: {
      overall: { mentioned: rate(4, 16), cited: rate(4, 16) },
      perEngine: (["chatgpt", "claude", "gemini", "perplexity"] as const).map((engine) => ({
        engine,
        label: engine,
        mentioned: rate({ chatgpt: 1, claude: 2, gemini: 1, perplexity: 0 }[engine], 4),
        cited: rate({ chatgpt: 1, claude: 1, gemini: 1, perplexity: 1 }[engine], 4),
        medianPosition: null,
      })),
      competitors: [
        { key: GURNIGLER.name, count: 9, domain: GURNIGLER.domain },
        { key: LOCHBACH.name, count: 7 },
        { key: STAEGLI.name, count: 4 },
      ],
      sources: [],
      competitorMethod: "names",
    },
    costUsd: 0.5,
    stoppedByBudget: false,
    startedAt: "2026-12-02T00:10:00.000Z",
    finishedAt: "2026-12-02T00:11:20.000Z",
    questionsStep: {
      city: "Emmental",
      site: { title: "Zwirbelmatt - zwirbelmatt-holzs Webseite!", defaultTitle: true, blockedBots: [] },
      kinds: ["general", "general", "general", "specialty"],
      evidence: EVIDENCE,
    },
  } as CheckResult & { questionsStep: unknown };
}

const row = () => ({
  id: "r6",
  domain: DOMAIN,
  status: "done" as const,
  input: { fake: false },
  result: check(),
  progress: null,
  error: null,
  created_at: "2026-12-02T00:10:00.000Z",
  finished_at: "2026-12-02T00:11:20.000Z",
});
/** The page as text: tags out, quotes and entities as people read them. */
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

describe("the own page that worked becomes the model for the weak questions", () => {
  const view = toResultView(DOMAIN, check());

  it("names the page, says how it worked, and asks for pages like it for the weak questions", () => {
    const step = view.nextSteps[0]!;
    expect(step.id).toBe("question");
    expect(step.title).toBe('Make more pages like your page "Betten"');
    expect(step.proof).toBe(
      'Your page "Betten" works: the AIs used it in 2 answers, and both named you first. That was for the question "Welchen Schreiner im Emmental empfiehlst du für ein Himmelbett?" (named in 3 of 4).',
    );
    // Round 7: numbers instead of "rarely", "never" only for 0; which question no AI used the website for stands at the question
    expect(step.detail).toBe(
      "No AI named you for 2 of the 4 questions. For 1 more, you were named in only 1 of 4 answers. If you offer these things, give each one a page like that one, with photos of your work, a price example and the towns you work in.",
    );
    // On the page: the proof as its own paragraph before the detail
    const page = plain(renderToStaticMarkup(createElement(CheckView, { initial: toCheckView(row()) })));
    expect(page).toContain(`${step.proof} ${step.detail}`);
    expect(step.links).toEqual([{ lead: "Your page", label: "Betten", url: BEDS }]);
    expect(step.items!.map((i) => i.question)).toEqual([
      `"${QUESTIONS[0]}" (named in 0 of 4, no AI used your website for it)`,
      `"${QUESTIONS[1]}" (named in 1 of 4)`,
      `"${QUESTIONS[2]}" (named in 0 of 4, no AI used your website for it)`,
    ]);
    // It replaces the general advice, and the unclear sentence is gone
    expect(`${step.proof} ${step.detail} ${step.more ?? ""}`).not.toMatch(/Show these topics|may mention some of this/);
  });

  it("only a page other than the homepage, used in 2 answers or more that mostly named the company", () => {
    expect(isHomepage(`https://${DOMAIN}/`)).toBe(true);
    expect(isHomepage(`https://www.${DOMAIN}/index.html`)).toBe(true);
    expect(isHomepage(`https://www.${DOMAIN}/de/`)).toBe(true);
    expect(isHomepage(BEDS)).toBe(false);
    // Used by only one answer: no proof, the general advice instead
    const once = check();
    once.answers[13] = { ...once.answers[13]!, sources: [HOME] };
    const general = toResultView(DOMAIN, once).nextSteps[0]!;
    expect(general.title).toBe("Show these topics on your website");
    expect(general.detail).toContain("A page of its own is easier for the AIs to find than a line on your homepage.");
    // The line about where the AIs did find you says what to do: the page of yours those answers used is the model
    expect(general.more).toBe(
      `AIs named you most often for the question "${QUESTIONS[3]}" (3 of 4). ChatGPT used your page "Betten" there: make the new pages like it.`,
    );
    expect(general.links).toEqual([{ lead: "Your page", label: "Betten", url: BEDS }]);
    // Used by more answers that did not name the company than by answers that did: no model either
    const mixed = check();
    for (const i of [8, 9]) mixed.answers[i] = { ...mixed.answers[i]!, sources: [BEDS_PAGE] };
    expect(toResultView(DOMAIN, mixed).nextSteps[0]!.title).toBe("Show these topics on your website");
  });

  it("calls the page by its title without the name of the website, or by its address", () => {
    expect(ownPageName({ url: BEDS, label: "Betten - zwirbelmatt-holzs Webseite!", titled: true }, BRAND, DOMAIN)).toBe("Betten");
    expect(ownPageName({ url: BEDS, label: "Zwirbelmatt Holzwerkstatt | Himmelbetten", titled: true }, BRAND, DOMAIN)).toBe("Himmelbetten");
    expect(ownPageName({ url: BEDS, label: "zwirbelmatt-holz.example/produkte/betten", titled: false }, BRAND, DOMAIN)).toBe(
      "zwirbelmatt-holz.example/produkte/betten",
    );
    // Only the name of the website in the title: the address
    expect(ownPageName({ url: BEDS, label: "Zwirbelmatt Holzwerkstatt", titled: true }, BRAND, DOMAIN)).toBe("zwirbelmatt-holz.example/produkte/betten");
  });
});

describe("by question: why it was asked, how often the own website was used, the place", () => {
  const view = toResultView(DOMAIN, check());
  const html = plain(renderToStaticMarkup(createElement(CheckView, { initial: toCheckView(row()) })));

  it("says why each question was asked, in a sentence", () => {
    expect(html).toContain(`Asked because your homepage says: “${EVIDENCE[0]}”`);
    expect(html).not.toContain("From your homepage:");
  });

  it("counts per question the answers that used the own website", () => {
    expect(view.answers.map((q) => q.used)).toEqual([0, 1, 0, 3]);
    expect(html).toContain("No AI named you. No AI used your website.");
    expect(html).toContain("Named by Claude (as 1st). Your website was used in 1 of 4 answers.");
    expect(html).toContain("Your website was used in 3 of 4 answers.");
  });

  it("gives the place also when the company came before all others and a name is written shorter in the text", () => {
    const claude = view.answers[1]!.answers.find((a) => a.engine === "claude")!;
    expect(claude.place).toBe(1);
    expect(view.answers[3]!.places).toEqual([
      { label: "ChatGPT", place: 1 },
      { label: "Claude", place: 1 },
      { label: "Gemini", place: 2 },
    ]);
    const matcher = brandMatcher(BRAND, DOMAIN);
    const base = { status: "ok" as const, mentioned: true, position: null };
    const named = (text: string, name: string) => placeInAnswer({ ...base, text, providers: [{ name }] }, matcher);
    // "Holzfux Schreiner" read by the core, "holzfux" in the text after the company: 1st
    expect(named("Zwirbelmatt Holzwerkstatt zuerst, dann holzfux in Rohrbach.", "Holzfux Schreiner")).toBe(1);
    // One of its words before the company: not sure, no place
    expect(named("Holzfux in Rohrbach, oder Zwirbelmatt Holzwerkstatt.", "Holzfux Schreiner")).toBeNull();
    // None of its words in the text: no place
    expect(named("Zwirbelmatt Holzwerkstatt zuerst.", "Holzfux Schreiner")).toBeNull();
    expect(wordsOf("Holzfux Schreiner AG")).toEqual(["Holzfux", "Schreiner"]);
  });

  it("one badge when an answer used the website and did not name the company, and a sentence on what that means", () => {
    expect(statusText({ status: "ok", mentioned: false, cited: true, place: null })).toBe("Used your website, did not name you");
    expect(statusText({ status: "ok", mentioned: false, cited: false, place: null })).toBe("Did not name you");
    expect(statusText({ status: "ok", mentioned: true, cited: true, place: 1 })).toBe("Named you as 1st");
    const list = plain(renderToStaticMarkup(createElement(AnswersList, { questions: view.answers, brandTerms: BRAND, domain: DOMAIN })));
    expect(list).toContain("Used your website, did not name you");
    expect(list).not.toMatch(/Did not name you\s+Used your website/);
    expect(html).toContain("“Used your website” means the AI opened a page of your website for this answer. It can do that and still recommend others");
  });
});

describe("rating and rank: general and all questions apart, no 'verdict', the place said outright", () => {
  const view = toResultView(DOMAIN, check());
  const html = plain(renderToStaticMarkup(createElement(CheckView, { initial: toCheckView(row()) })));

  it("no word 'verdict' anywhere on the page", () => {
    expect(html).not.toMatch(/verdict/i);
    expect(view.verdictLegend).toMatch(/^The levels count the answers to the general questions/);
  });

  it("the general questions (of 12) and all questions (of 16) each with their own count, and the range across levels", () => {
    expect(view.verdict.label).toBe("Rarely named for general questions");
    expect(view.generalLine).toBe("Named in 1 of 12 answers (3 questions, each asked to 4 AIs).");
    // The specialty by name, and how it would read on its own (round 8)
    expect(view.allLine).toBe(
      'Named in 4 of 16 answers (4 questions, each asked to 4 AIs). Your specialty (Himmelbett): named in 3 of 4 answers. On its own that would read "Often named".',
    );
    expect(view.rangeLine).toBe(
      "Asked again, the same questions would likely give 0 to 4 of 12. With so few answers, the next check could come out one level higher or lower.",
    );
    expect(html).toMatch(/General questions Named in 1 of 12 answers .* All questions Named in 4 of 16 answers/);
    expect(html).toContain("These 4 questions come from your homepage. Other questions about your business could give other numbers.");
    expect(html).not.toContain("Different questions could give a different result.");
  });

  it("the place in the rank, with the tie and who is ahead; a name with a comma in quotes", () => {
    expect(view.rank).toBe(
      '3rd place among the companies named, counted over all 16 answers: you were named in 4, as often as Stägli Schreinerei. Ahead of you: "Gurnigler, Die Möbelschreiner" (9 answers) and Lochbach Holzbau (7 answers).',
    );
    expect(html).toContain(view.rank!);
  });
});

describe("names on the card and in the step are the same, and a comma does not split a name", () => {
  const view = toResultView(DOMAIN, check());
  const html = plain(renderToStaticMarkup(createElement(CheckView, { initial: toCheckView(row()) })));

  it("the card of the question and the line of the step name the same companies", () => {
    expect(view.answers[0]!.topOther).toEqual({ keys: [GURNIGLER.name, LOCHBACH.name], others: 0, count: 3, counted: 4 });
    expect(html).toContain('Other companies recommended most: "Gurnigler, Die Möbelschreiner" and Lochbach Holzbau, in 3 of 4 answers each.');
    const item = view.nextSteps[0]!.items![0]!;
    expect(item.tip).toBe(
      'Add a page about "Möbel nach Mass". The AIs recommended "Gurnigler, Die Möbelschreiner" and Lochbach Holzbau most often, in 3 of 4 answers each.',
    );
    // Every name of the card is in the step, also with three tied
    view.answers.slice(0, 3).forEach((q, i) => {
      for (const key of q.topOther!.keys) expect(view.nextSteps[0]!.items![i]!.tip).toContain(key);
    });
  });
});

describe("steps: up to four with a reason each, every directory linked, honest words about checking again", () => {
  const view = toResultView(DOMAIN, check());
  const html = plain(renderToStaticMarkup(createElement(CheckView, { initial: toCheckView(row()) })));

  it("four steps when there are four: the model page, the title, the directories, the competitor ahead", () => {
    expect(view.nextSteps.map((s) => s.id)).toEqual(["question", "title", "listing", "competitor"]);
    const competitor = view.nextSteps[3]!;
    expect(competitor.title).toBe('See why the AIs name "Gurnigler, Die Möbelschreiner"');
    expect(competitor.detail).toMatch(/^It was named in 9 answers, you in 4\./);
  });

  it("the directory step links every directory it names, under one lead, and says nothing about prices", () => {
    const listing = view.nextSteps[2]!;
    expect(listing.title).toBe("Check your entries on daibau.ch, local.ch and marktindex.ch");
    expect(listing.links!.map((l) => l.url)).toEqual(["https://daibau.ch/", "https://local.ch/", "https://marktindex.ch/"]);
    expect(html).toContain("Websites: daibau.ch · local.ch · marktindex.ch");
    expect(listing.detail).toContain("Check first whether an entry costs anything.");
    expect(listing.detail).not.toMatch(/\bfree\b|\bpaid\b|CHF/);
  });

  it("checking again: no promise the next sentence takes back, the weeks AIs need, the date, and what to compare", () => {
    expect(html).toContain("When to check again");
    expect(html).not.toContain("Want to see if it improves?");
    expect(html).toContain("AIs often find a new or changed page only after a few weeks.");
    expect(html).toContain("A new free check of this website is possible from 1 January 2027");
    expect(compareText(view)).toBe(
      "The new check writes new questions from your website, so its numbers can also change for that reason. Compare the general questions: this time the AIs named you in 1 of 12 answers to them. The reminder below keeps this number for you; this result is deleted after 90 days.",
    );
    // Without kinds of questions: the questions about the same topics
    expect(compareText({ ...view, verdictBasis: "all", kinds: null })).toBe(
      "The new check writes new questions from your website, so its numbers can also change for that reason. Compare the questions about the same topics, not only the total (this time 4 of 16 answers). The reminder below keeps this number for you; this result is deleted after 90 days.",
    );
  });
});

describe("a strong product company gets no small business words", () => {
  // A form tool invented for this test: sells online, no other company named more often, "Sometimes" for general questions
  const QS = [
    "Which form builder would you recommend for surveys?",
    "Which tool would you recommend for quizzes?",
    "Which tool would you recommend for event sign-ups?",
    "Which form builder would you recommend with AI follow-up questions?",
  ];
  const input: StepInput = {
    domain: "formkit.example",
    brand: "Formkit",
    questions: [
      { question: QS[0]!, named: 3, counted: 4, kind: "general", used: 1 },
      { question: QS[1]!, named: 0, counted: 4, kind: "general", used: 0, top: { keys: ["Quizzly"], others: 0, count: 4, counted: 4 } },
      { question: QS[2]!, named: 0, counted: 4, kind: "general", used: 0 },
      { question: QS[3]!, named: 3, counted: 4, kind: "specialty", used: 1 },
    ],
    overall: { mentioned: rate(6, 16), cited: rate(2, 16) },
    strong: false,
    engines: (["chatgpt", "claude", "gemini", "perplexity"] as const).map((engine, i) => ({
      engine,
      label: engine,
      mentioned: rate([0, 2, 2, 2][i]!, 4),
      cited: rate([0, 0, 0, 2][i]!, 4),
    })),
    competitors: [{ key: "Surveyor", count: 6, domain: "surveyor.example", perQuestion: [2, 0, 0, 4] }],
    listings: [],
    namedAndUsed: { named: 6, used: 2 },
    city: null,
  };
  const steps = nextSteps(input);

  it("no 'see why the AIs name' a company that was not named more often: where it keeps up instead", () => {
    expect(steps.map((s) => s.id)).toEqual(["question", "catch-up", "cite"]);
    expect(steps[1]!.title).toBe("See where Surveyor was named more often than you");
    expect(steps[1]!.detail).toContain("Surveyor was named in 6 of 16 answers, as often as you.");
  });

  it("speaks about the product, never 'how to reach you', 'the towns you work in' or photos of work", () => {
    const all = steps.map((s) => `${s.title} ${s.detail} ${(s.items ?? []).map((i) => i.tip).join(" ")} ${s.more ?? ""}`).join(" ");
    expect(all).not.toMatch(/how to reach you|towns you work in|photos of your work|price example/);
    expect(steps[2]!.detail).toContain("Make sure the pages about your main topics say plainly what your product does, for whom and what it costs");
    expect(steps[2]!.title).toBe("Get the AIs to use your own website");
    // Which questions no AI used the website for: at each question
    expect(steps[0]!.items!.map((i) => i.question)).toEqual([
      `"${QS[1]}" (named in 0 of 4, no AI used your website for it)`,
      `"${QS[2]}" (named in 0 of 4, no AI used your website for it)`,
    ]);
  });
});
