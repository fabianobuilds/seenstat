// Round 7 (Kundenblick round 6): an honest sentence about the AIs, the same count per question as for the whole check
// (Provider.key), tips without nonsense and with something to do, a step for a local business whose homepage does not say where
// it is, numbers with their unit and names instead of "and 2 others", a note at the form that results are public, and shorter
// lists of pages under each answer. Every business here is invented (web addresses under .example).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Answer, CheckResult, Source } from "@seenstat/core";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
import { AnswersList, SOURCES_SHOWN, visibleSources } from "@/components/answers-list";
import { CheckForm, PUBLIC_NOTE } from "@/components/check-form";
import { CheckView } from "@/components/check-view";
import { reminderFileName, savedText } from "@/components/reminder-button";
import { cleanContact, providersOf, questionsStepFrom, questionsStepOf } from "@/lib/core-extra";
import { fakeRunCheck, fakeSuggestQuestions } from "@/lib/fake-engine";
import { isMainTopic, nextSteps, type StepInput } from "@/lib/next-steps";
import { junkTitle, listKey, readableAddress, sourcesForPage } from "@/lib/sources";
import { rate } from "@/lib/stats";
import { compactAnswer } from "@/lib/stored";
import { enginesSentence, rankSentence } from "@/lib/verdict";
import { type AnswerView, toCheckView, toResultView } from "@/lib/view";

/** The page as text: tags out, quotes and entities as people read them. */
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

const row = (label: string, hits: number, total = 4) => ({ label, mentioned: rate(hits, total) });
const RANGE_NOTE = "The thin line under each bar shows the likely range for these questions if they were asked again.";

describe("the sentence under 'By AI' says what the bars show", () => {
  it("0, 3, 1, 0 of 4: who named you most, who never, and that this could be chance; never 'the same'", () => {
    const text = enginesSentence([row("ChatGPT", 0), row("Claude", 3), row("Gemini", 1), row("Perplexity", 0)])!;
    expect(text).toBe(
      `Claude named you most often, in 3 of 4 answers. ChatGPT and Perplexity did not name you in any answer. With 4 answers each, these differences could be chance. ${RANGE_NOTE}`,
    );
    expect(text).not.toMatch(/same|about equal|small differences mean nothing/i);
  });

  it("4, 4, 4, 3 of 4: the one that differs by name, no 'the same'", () => {
    expect(enginesSentence([row("ChatGPT", 3), row("Claude", 4), row("Gemini", 4), row("Perplexity", 4)])).toBe(
      `ChatGPT named you in 3 of 4 answers, the other three AIs in all 4. With 4 answers each, this difference could be chance. ${RANGE_NOTE}`,
    );
  });

  it("a gap too large for chance is said as such; the same counts may say 'all'", () => {
    expect(enginesSentence([row("ChatGPT", 0), row("Claude", 4), row("Gemini", 0), row("Perplexity", 0)])).toBe(
      `Claude named you in all 4 answers, the other three AIs in none. With 4 answers each, a gap this large is unlikely to be chance alone. ${RANGE_NOTE}`,
    );
    expect(enginesSentence([row("ChatGPT", 0), row("Claude", 4), row("Gemini", 2), row("Perplexity", 2)])).toBe(
      `Claude named you most often, in all 4 answers. ChatGPT did not name you in any answer. With 4 answers each, a gap this large is unlikely to be chance alone. ${RANGE_NOTE}`,
    );
    expect(enginesSentence([row("ChatGPT", 2), row("Claude", 2), row("Gemini", 2), row("Perplexity", 2)])).toBe(
      `All four AIs named you in 2 of 4 answers. With 4 answers each, the numbers can move. ${RANGE_NOTE}`,
    );
    expect(enginesSentence([row("ChatGPT", 0), row("Claude", 2), row("Gemini", 2), row("Perplexity", 2)])).toBe(
      `ChatGPT did not name you in any answer, the other three AIs named you in 2 of 4. With 4 answers each, this difference could be chance. ${RANGE_NOTE}`,
    );
    expect(enginesSentence([row("ChatGPT", 0, 0)])).toBeNull();
  });
});

// A carpentry shop invented for this test: Chlosterholz Möbel in the Emmental. Its rival "Wydenhof" is written two ways; the
// core counts both under one key.
const DOMAIN = "chlosterholz-moebel.example";
const BRAND = ["Chlosterholz Möbel"];
const QUESTIONS = [
  "Welche Schreinerei im Emmental empfiehlst du für Möbel?",
  "Welche Schreinerei im Emmental empfiehlst du für Salontische?",
  "Welche Schreinerei im Emmental empfiehlst du für eine Holzbank?",
  "Welche Schreinerei im Emmental empfiehlst du für ein Himmelbett?",
];
const WYDENHOF_A = { name: "Wydenhof Schreinerei und Holzbau GmbH", key: "Wydenhof Schreinerei" };
const WYDENHOF_B = { name: "Wydenhof Schreinerei-Holzbau GmbH", key: "Wydenhof Schreinerei" };
const LOCHBACH = { name: "Lochbach Holzbau", key: "Lochbach Holzbau", domain: "lochbach.example" };
const STAEGLI = { name: "Stägli Schreinerei", key: "Stägli Schreinerei" };
const BEDS = "https://www.chlosterholz-moebel.example/produkte/betten/";
const ownPage = (url: string, title: string): Source => ({ url, domain: DOMAIN, title });

type P = { name: string; key?: string; domain?: string };
function answer(engine: Answer["engine"], question: string, providers: P[], extra: Partial<Answer> = {}): Answer {
  return {
    engine,
    model: `${engine}/model`,
    question,
    run: 1,
    status: "ok",
    text: `Gute Betriebe: ${providers.map((p) => p.name).join("; ")}.`,
    mentioned: false,
    cited: false,
    position: null,
    providerDomains: [],
    sources: [],
    providers,
    costUsd: 0,
    durationMs: 0,
    ...extra,
  } as Answer;
}

function check(options: { keys?: boolean; contact?: { address: boolean; phone: boolean; place: boolean } | null } = {}): CheckResult {
  const keys = options.keys ?? true;
  const strip = (list: P[]) => (keys ? list : list.map(({ key: _key, ...rest }) => rest));
  const [q1, q2, q3, q4] = QUESTIONS as [string, string, string, string];
  const named = (text: string, providers: P[], sources: Source[] = []) => ({ text, mentioned: true, cited: sources.length > 0, sources, providers: strip(providers) });
  const answers: Answer[] = [
    // 1 (Möbel): not named, own website not used. Wydenhof in 2 answers under two spellings, Lochbach in 1
    answer("chatgpt", q1, strip([WYDENHOF_A])),
    answer("claude", q1, strip([WYDENHOF_B, LOCHBACH])),
    answer("gemini", q1, strip([STAEGLI])),
    answer("perplexity", q1, []),
    // 2 (Salontische): Claude names the shop third; own website used once
    answer("chatgpt", q2, strip([LOCHBACH])),
    answer("claude", q2, [], named("Lochbach Holzbau und Stägli Schreinerei, dann Chlosterholz Möbel.", [LOCHBACH, STAEGLI], [ownPage(`https://${DOMAIN}/`, "Chlosterholz Möbel")])),
    answer("gemini", q2, strip([LOCHBACH])),
    answer("perplexity", q2, strip([STAEGLI])),
    // 3 (Holzbank): Gemini names the shop first; website not used
    answer("chatgpt", q3, strip([WYDENHOF_A])),
    answer("claude", q3, strip([LOCHBACH])),
    answer("gemini", q3, [], named("Chlosterholz Möbel baut Bänke. Auch Wydenhof Schreinerei-Holzbau GmbH.", [WYDENHOF_B])),
    answer("perplexity", q3, strip([STAEGLI])),
    // 4 (Himmelbett): named twice, both used the page about beds
    answer("chatgpt", q4, [], named("Chlosterholz Möbel zuerst, dann Lochbach Holzbau.", [LOCHBACH], [ownPage(BEDS, "Betten - Chlosterholz Möbel")])),
    answer("claude", q4, [], named("Chlosterholz Möbel für Himmelbetten.", [], [ownPage(BEDS, "Betten - Chlosterholz Möbel")])),
    answer("gemini", q4, strip([LOCHBACH])),
    answer("perplexity", q4, strip([WYDENHOF_A])),
  ];
  const engines = ["chatgpt", "claude", "gemini", "perplexity"] as const;
  return {
    input: { domain: DOMAIN, country: "CH", language: "de", tier: "cheap", runs: 1, brandTerms: BRAND, questions: QUESTIONS, engines: [...engines] },
    answers,
    summary: {
      overall: { mentioned: rate(4, 16), cited: rate(3, 16) },
      perEngine: engines.map((engine) => ({
        engine,
        label: engine,
        mentioned: rate({ chatgpt: 1, claude: 2, gemini: 1, perplexity: 0 }[engine], 4),
        cited: rate({ chatgpt: 1, claude: 2, gemini: 0, perplexity: 0 }[engine], 4),
        medianPosition: null,
      })),
      // As the core counts after merging: Wydenhof once per answer under one key
      competitors: [
        { key: "Lochbach Holzbau", count: 7, domain: "lochbach.example" },
        { key: "Wydenhof Schreinerei", count: 5 },
        { key: "Stägli Schreinerei", count: 5 },
      ],
      sources: [],
      competitorMethod: "names",
    },
    costUsd: 0.5,
    stoppedByBudget: false,
    startedAt: "2026-12-02T05:00:00.000Z",
    finishedAt: "2026-12-02T05:01:30.000Z",
    questionsStep: {
      city: "Emmental",
      site: {
        title: "Chlosterholz Möbel - chlosterholz-moebels Webseite!",
        defaultTitle: true,
        blockedBots: [],
        ...(options.contact === null ? {} : { contact: options.contact ?? { address: false, phone: false, place: true } }),
      },
      kinds: ["general", "general", "general", "specialty"],
      evidence: ["Möbel aus Holz", "diverse Tische, wie z.B. Salontische", "Holzbank aus Esche", "Himmelbett mit Nachttisch"],
    },
  } as CheckResult;
}

const viewRow = (result: CheckResult) => ({
  id: "r7",
  domain: DOMAIN,
  status: "done" as const,
  input: { fake: false },
  result,
  progress: null,
  error: null,
  created_at: "2026-12-02T05:00:00.000Z",
  finished_at: "2026-12-02T05:01:30.000Z",
});

describe("each question counts the companies the same way as the whole check (Provider.key)", () => {
  it("with keys: two spellings of one company count together on the card of the question, as in 'Also recommended'", () => {
    const view = toResultView(DOMAIN, check());
    expect(view.answers[0]!.topOther).toEqual({ keys: ["Wydenhof Schreinerei"], others: 0, count: 2, counted: 4 });
    const html = plain(renderToStaticMarkup(createElement(CheckView, { initial: toCheckView(viewRow(check())) })));
    expect(html).toContain("Other company recommended most: Wydenhof Schreinerei, in 2 of 4 answers.");
    // The key is the one of "Also recommended"
    expect(view.competitors.map((c) => c.key)).toContain("Wydenhof Schreinerei");
    // The step line names the same company as the card (without the homepage step, which takes this question on top)
    const question = toResultView(DOMAIN, check({ contact: null })).nextSteps.find((s) => s.id === "question")!;
    expect(question.items![0]!.tip).toContain("Wydenhof Schreinerei most often, in 2 of 4 answers.");
  });

  it("without keys (older results): the spellings are merged the way the core merges them, so the card agrees as well", () => {
    const view = toResultView(DOMAIN, check({ keys: false }));
    expect(view.answers[0]!.topOther!.count).toBe(2);
  });

  it("the key is stored with the answer, and an answer without keys keeps its providers as they were", () => {
    const stored = compactAnswer(check().answers[0]!);
    expect(providersOf(stored)).toEqual([{ name: WYDENHOF_A.name, key: WYDENHOF_A.key }]);
    expect(providersOf(compactAnswer(check({ keys: false }).answers[0]!))).toEqual([{ name: WYDENHOF_A.name }]);
  });
});

describe("tips without nonsense, each line with something to do", () => {
  const local: StepInput = {
    domain: DOMAIN,
    brand: "Chlosterholz Möbel",
    questions: [
      { question: QUESTIONS[0]!, named: 0, counted: 4, kind: "general", used: 0, top: { keys: ["Wydenhof Schreinerei"], others: 0, count: 2, counted: 4 } },
      { question: QUESTIONS[1]!, named: 1, counted: 4, kind: "general", used: 1 },
      { question: QUESTIONS[2]!, named: 1, counted: 4, kind: "general", used: 0 },
      { question: QUESTIONS[3]!, named: 2, counted: 4, kind: "specialty", used: 2 },
    ],
    overall: { mentioned: rate(4, 16), cited: rate(3, 16) },
    engines: [],
    competitors: [],
    city: "Emmental",
    site: { title: "Chlosterholz Möbel", defaultTitle: false },
  };

  it("no page about the thing the whole website is about: the homepage should say it", () => {
    expect(isMainTopic("Möbel", { brand: "Chlosterholz Möbel", domain: DOMAIN, site: null })).toBe(true);
    // Found in the web address alone, spelled "oe"
    expect(isMainTopic("Möbel", { brand: "", domain: "talgrund-moebel.example", site: null })).toBe(true);
    expect(isMainTopic("Salontische", { brand: "Chlosterholz Möbel", domain: DOMAIN, site: null })).toBe(false);
    // A general question without a topic in its words is no question about the whole website
    const alternatives = nextSteps({
      ...local,
      questions: [{ question: "Welche guten Alternativen gibt es zu den bekanntesten Namen in diesem Bereich?", named: 0, counted: 4, kind: "general", used: 0 }],
    }).find((s) => s.id === "question")!;
    expect(alternatives.items![0]!.tip).toBe("Add a page that answers this question.");
    const step = nextSteps(local).find((s) => s.id === "question")!;
    const [moebel, salon, bank] = step.items!;
    expect(moebel!.tip).toMatch(/^Your whole website is about this: say plainly on your homepage who you are, what you do and where\./);
    expect(moebel!.tip).not.toContain('page about "Möbel"');
    expect(salon!.tip).toBe('Add a page about "Salontische".');
    expect(bank!.tip).toBe('Add a page about "Holzbank".');
    // The step speaks to both kinds of lines, without a sentence that a page of its own is better (round 8: no contradiction)
    expect(step.detail).toContain("Below, for each question, what to do.");
    expect(step.detail).not.toMatch(/page of its own|easier for the AIs/);
    expect(moebel!.tip).not.toMatch(/needs no page of its own/);
  });

  it("'never' only for 0; '1 of 4' as a number, never 'rarely'", () => {
    const step = nextSteps(local).find((s) => s.id === "question")!;
    expect(step.detail).toMatch(/^No AI named you for 1 of the 4 questions\. For 2 more, you were named in only 1 of 4 answers each\./);
    expect(`${step.title} ${step.detail}`).not.toMatch(/rarely/i);
    const one = nextSteps({ ...local, questions: [local.questions[1]!, { ...local.questions[3]!, named: 3 }] }).find((s) => s.id === "question")!;
    expect(one.detail).toMatch(/^AIs named you in only 1 of 4 answers for this question\./);
  });

  it("says at each question when no AI used the own website for it", () => {
    const step = nextSteps(local).find((s) => s.id === "question")!;
    expect(step.items!.map((i) => i.question)).toEqual([
      `"${QUESTIONS[0]}" (named in 0 of 4, no AI used your website for it)`,
      `"${QUESTIONS[1]}" (named in 1 of 4)`,
      `"${QUESTIONS[2]}" (named in 1 of 4, no AI used your website for it)`,
    ]);
    expect(step.detail).not.toMatch(/For \d+ of the questions below/);
  });

  it("the line about where the AIs did find you says what to do, or is left out", () => {
    // Without a page of the own website those answers used: no line
    expect(nextSteps(local).find((s) => s.id === "question")!.more).toBeUndefined();
    const withPage = nextSteps({
      ...local,
      questions: local.questions.map((q, i) =>
        i === 3 ? { ...q, namedPages: [{ name: "Team", url: `https://${DOMAIN}/team/`, by: ["Gemini"] }, { name: "BETTEN", url: BEDS, by: ["Gemini"] }] } : q,
      ),
    }).find((s) => s.id === "question")!;
    // The page that matches the topic of the question ("Himmelbett", in "betten") wins over the first one
    expect(withPage.more).toBe(`AIs named you most often for the question "${QUESTIONS[3]}" (2 of 4). Gemini used your page "BETTEN" there: make the new pages like it.`);
    expect(withPage.links).toEqual([{ lead: "Your page", label: "BETTEN", url: BEDS }]);
  });

  it("all of it on the result page: the step for the homepage and the per question lines", () => {
    // Without the homepage step on top, the question about the whole website stays in the question step
    const view = toResultView(DOMAIN, check({ contact: null }));
    const question = view.nextSteps.find((s) => s.id === "question")!;
    expect(question.items![0]!.tip).toMatch(/^Your whole website is about this/);
    expect(question.items![0]!.question).toBe(`"${QUESTIONS[0]}" (named in 0 of 4, no AI used your website for it)`);
    expect(question.items![2]!.question).toBe(`"${QUESTIONS[2]}" (named in 1 of 4, no AI used your website for it)`);
    // With it, that question is said once, in the homepage step, and the question step keeps the topics for pages
    const withContact = toResultView(DOMAIN, check()).nextSteps;
    expect(withContact[0]!.detail).toContain(`For "${QUESTIONS[0]}", what your whole website is about, no AI named you (0 of 4 answers).`);
    expect(withContact.find((s) => s.id === "question")!.items!.map((i) => i.question).join(" ")).not.toContain(QUESTIONS[0]!);
    // The page about beds: used by both answers that named the shop for the bed, so it is the model page
    expect(question.title).toBe('Make more pages like your page "Betten"');
  });
});

describe("a local business whose homepage does not say where it is", () => {
  it("with contact: a step on top saying exactly what is missing; the default title a short step of its own (round 8)", () => {
    const view = toResultView(DOMAIN, check());
    const first = view.nextSteps[0]!;
    expect(first.id).toBe("contact");
    expect(first.title).toBe("Say on your homepage where you are");
    expect(first.detail).toMatch(
      /^Your homepage does not say where you are: it has no street address and no phone number\. Add your address, your phone number and the places you serve \(such as Emmental\), as text\./,
    );
    expect(first.detail).not.toContain("title");
    // The title is a step of its own again, with the place in the words of the website
    const title = view.nextSteps.find((s) => s.id === "title")!;
    expect(title.title).toBe("Give your homepage a real title");
    expect(title.detail).toContain('"Chlosterholz Möbel | [what you offer] im Emmental"');
    expect(title.detail).toContain("In most website builders you find the title under page settings or SEO settings.");
    expect(first.developer).toContain("LocalBusiness structured data");
  });

  it("only what is missing: the town alone", () => {
    const steps = toResultView(DOMAIN, check({ contact: { address: true, phone: true, place: false } })).nextSteps;
    expect(steps[0]!.detail).toMatch(/^Your homepage does not say where you are: it has no town or region\. Add the places you serve \(such as Emmental\), as text\./);
  });

  it("without contact, with everything there, or for a business that sells everywhere: no such step", () => {
    expect(toResultView(DOMAIN, check({ contact: null })).nextSteps.map((s) => s.id)).not.toContain("contact");
    expect(toResultView(DOMAIN, check({ contact: { address: true, phone: true, place: true } })).nextSteps.map((s) => s.id)).not.toContain("contact");
    const online = check();
    (online as CheckResult & { questionsStep: { city: string | null } }).questionsStep.city = null;
    expect(toResultView(DOMAIN, online).nextSteps.map((s) => s.id)).not.toContain("contact");
  });

  it("the contact flags are stored only when all three are true or false", () => {
    expect(cleanContact({ address: false, phone: true, place: true })).toEqual({ address: false, phone: true, place: true });
    expect(cleanContact({ address: "no", phone: true, place: true })).toBeUndefined();
    expect(cleanContact(null)).toBeUndefined();
    const step = questionsStepFrom({
      brand: "Chlosterholz Möbel",
      brandTerms: BRAND,
      category: "Schreinerei",
      city: "Emmental",
      country: "CH",
      language: "de",
      questions: QUESTIONS,
      costUsd: 0,
      site: { title: "Chlosterholz Möbel", defaultTitle: false, contact: { address: false, phone: false, place: true } },
    });
    expect(step.site?.contact).toEqual({ address: false, phone: false, place: true });
    expect(questionsStepOf({ ...check(), questionsStep: step } as CheckResult).site?.contact).toEqual({ address: false, phone: false, place: true });
  });
});

describe("numbers with their unit, the own number in the rank, names instead of 'and 2 others'", () => {
  it("the rank says what it counts and the own number, every count with 'answers'", () => {
    const view = toResultView(DOMAIN, check());
    expect(view.rank).toBe(
      "4th place among the companies named, counted over all 16 answers: you were named in 4. Ahead of you: Lochbach Holzbau (7 answers), Wydenhof Schreinerei (5 answers) and Stägli Schreinerei (5 answers).",
    );
    expect(view.rank).not.toMatch(/\(\d+\)/);
    expect(rankSentence(4, [{ key: "Wydenhof", count: 6 }, { key: "Lochbach", count: 4 }], 16, "names")).toBe(
      "2nd place among the companies named, counted over all 16 answers: you were named in 4, as often as Lochbach. Ahead of you: Wydenhof (6 answers).",
    );
  });

  it("tied companies are named, up to six on the card and in the step", () => {
    const five = ["Aebi Holz", "Bärtschi Möbel", "Chilchmatt Schreinerei", "Dorfholz", "Eggiwil Werkstatt"];
    const input: StepInput = {
      domain: DOMAIN,
      questions: [{ question: QUESTIONS[1]!, named: 0, counted: 4, kind: "general", top: { keys: five, others: 0, count: 2, counted: 4 } }],
      overall: { mentioned: rate(0, 4), cited: rate(0, 4) },
      engines: [],
      competitors: [],
      city: "Emmental",
    };
    const tip = nextSteps(input).find((s) => s.id === "question")!.items![0]!.tip;
    expect(tip).toContain("Aebi Holz, Bärtschi Möbel, Chilchmatt Schreinerei, Dorfholz and Eggiwil Werkstatt most often, in 2 of 4 answers each.");
    expect(tip).not.toMatch(/others/);
  });

  it("the range under the rating in calm words", () => {
    const view = toResultView(DOMAIN, check());
    expect(view.rangeLine).toMatch(/With so few answers, the next check could come out (?:one level|up to two levels) (?:higher|lower)/);
    expect(view.rangeLine).not.toMatch(/could also read/);
  });
});

describe("who sees a result: said at the form, before anyone starts", () => {
  it("the form says the result is public for 30 days", () => {
    expect(PUBLIC_NOTE).toBe("The result is public: anyone with its link, and anyone who checks the same website within 30 days, sees it.");
    const html = plain(renderToStaticMarkup(createElement(CheckForm)));
    expect(html).toContain(PUBLIC_NOTE);
    // Before the button is pressed: in the form itself
    expect(renderToStaticMarkup(createElement(CheckForm))).toMatch(/<form[^>]*>.*The result is public.*<\/form>/s);
  });

  it("the calendar file says where it lands", () => {
    expect(reminderFileName("chlosterholz-moebel.example")).toBe("check-chlosterholz-moebel.example-again.ics");
    expect(savedText("chlosterholz-moebel.example")).toBe(
      "Saved as check-chlosterholz-moebel.example-again.ics in your downloads folder. Open that file to add the reminder to your calendar.",
    );
  });
});

describe("the pages under an answer: at most 12 shown, short names without the query part", () => {
  // 56 pages of other websites, one of them with a query part as its title, then a page of the own website
  const sources: Source[] = [
    ...Array.from({ length: 55 }, (_, i) => ({ url: `https://guide${i + 1}.example/best-carpenters-${i + 1}`, domain: `guide${i + 1}.example`, title: `Guide ${i + 1}` })),
    { url: "https://www.formhub.example/pricing/?username=hidden-customer", domain: "formhub.example", title: "?username=hidden-customer" },
    { url: `https://${DOMAIN}/produkte/betten/`, domain: DOMAIN, title: "Betten - Chlosterholz Möbel" },
  ];
  const pages = sourcesForPage(sources).map((s, i) => (i === 56 ? { ...s, own: true } : s));

  it("57 pages: 12 shown, the own page among them, the rest behind 'Show all 57 pages'", () => {
    expect(pages).toHaveLength(57);
    const visible = visibleSources(pages, false);
    expect(visible.filter(Boolean)).toHaveLength(SOURCES_SHOWN);
    // The own page takes the last place, so "Used your website" can be checked without a click
    expect(visible[56]).toBe(true);
    expect(visible[11]).toBe(false);
    expect(visible[12]).toBe(false);
    // Many own pages: still at most 12
    expect(visibleSources(pages.map((p) => ({ ...p, own: true })), false).filter(Boolean)).toHaveLength(SOURCES_SHOWN);
    expect(visibleSources(pages, true).every(Boolean)).toBe(true);
    const view: AnswerView = {
      engine: "perplexity",
      label: "Perplexity",
      run: 1,
      status: "ok",
      text: "Gute Betriebe in der Region [13].",
      mentioned: false,
      cited: true,
      sources: pages,
      providers: [],
      place: null,
      ahead: null,
    };
    const html = renderToStaticMarkup(
      createElement(AnswersList, {
        questions: [{ question: QUESTIONS[0]!, kind: "general", evidence: null, named: 0, counted: 1, used: 1, namedBy: [], places: [], topOther: null, namedPages: [], answers: [view] }],
        brandTerms: BRAND,
        domain: DOMAIN,
      }),
    );
    expect(html).toContain("Show all 57 pages");
    expect((html.match(/<li [^>]*hidden=""/g) ?? []).length).toBe(57 - SOURCES_SHOWN);
    // A user name in the address never shows as the name of the page
    expect(plain(html)).not.toContain("?username=");
    expect(pages[55]!.label).toBe("formhub.example/pricing");
    expect(pages[55]!.titled).toBe(false);
  });

  it("short names: host and short path, never the query; titles that are no titles are replaced", () => {
    expect(readableAddress("https://www.formhub.example/pricing/?username=hidden-customer")).toBe("formhub.example/pricing");
    expect(readableAddress("https://help.formhub.example/api/v2/help_center/en-us/articles.json?page=4&per_page=100")).toBe(
      "help.formhub.example/api/v2/help_center/en-us/articles.json",
    );
    expect(readableAddress("https://help.formhub.example/api/v2/help_center/en-us/all-the-articles-of-the-centre.json")).toBe(
      "help.formhub.example/api/…/all-the-articles-of-the-centre.json",
    );
    expect(readableAddress("https://help.formhub.example/hc/en-us/articles/360035487372-frequently-asked-questions")).toBe(
      "help.formhub.example/hc/…/frequently-asked-questions",
    );
    expect(junkTitle("?username=hidden-customer")).toBe(true);
    expect(junkTitle("page=4&per_page=100")).toBe(true);
    expect(junkTitle("articles.json")).toBe(true);
    expect(junkTitle("Holzbank aus Esche")).toBe(false);
    expect(junkTitle("Q&A")).toBe(false);
  });

  it("the same page with another query part is listed once, with all its numbers; a script keeps its query", () => {
    expect(listKey("https://www.formhub.example/pricing/?username=a")).toBe(listKey("https://formhub.example/pricing?username=b"));
    expect(listKey("https://blog.example/index.php?id=3")).not.toBe(listKey("https://blog.example/index.php?id=4"));
    expect(listKey("https://blog.example/?p=12")).not.toBe(listKey("https://blog.example/?p=13"));
    const merged = sourcesForPage([
      { url: "https://www.formhub.example/pricing/?username=a", domain: "formhub.example", title: "?username=a", index: 3 },
      { url: "https://www.formhub.example/pricing/?username=b", domain: "formhub.example", title: "?username=b", index: 4 },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.refs).toEqual([3, 4]);
    expect(merged[0]!.label).toBe("formhub.example/pricing");
  });
});

describe("a strong result: where others came before it, and the pages of theirs the AIs used", () => {
  const input: StepInput = {
    domain: "formkit.example",
    brand: "Formkit",
    questions: [
      {
        question: "Which form builder would you recommend for surveys?",
        named: 4,
        counted: 4,
        kind: "general",
        used: 1,
        places: { known: 4, first: 0 },
        ahead: [
          { key: "Quizzly", count: 4, pages: [{ url: "https://quizzly.example/pricing", label: "quizzly.example/pricing", count: 2 }] },
          { key: "Surveyor", count: 2, pages: [] },
        ],
      },
      { question: "Which no-code form tool would you recommend?", named: 4, counted: 4, kind: "general", used: 1, places: { known: 4, first: 4 }, ahead: [] },
    ],
    overall: { mentioned: rate(8, 8), cited: rate(2, 8) },
    strong: true,
    engines: [],
    competitors: [],
    city: null,
  };

  it("names the question, who came before and the pages, with links, and says what to do", () => {
    const step = nextSteps(input).find((s) => s.id === "ahead")!;
    expect(step.title).toBe("See who the AIs name before you");
    expect(step.detail).toBe(
      "The AIs named you often, but first in only 4 of the 8 answers that named you. Below, who came before you and their pages the AIs used: compare them with yours.",
    );
    expect(step.items).toEqual([
      {
        question: '"Which form builder would you recommend for surveys?" (named in 4 of 4, first in none)',
        tip: "Named before you: Quizzly (4 answers) and Surveyor (2 answers). The AIs used this page of Quizzly there.",
        links: [{ lead: "Page", label: "quizzly.example/pricing", url: "https://quizzly.example/pricing" }],
      },
    ]);
    // One text says what to do (round 8), no second paragraph after the list
    expect(step.more).toBeUndefined();
  });

  it("the real typeform.com check: where it was not first, who was ahead, and their pages", () => {
    // Read from the frozen fixture of the real check (a large known brand)
    return import("./fixtures/typeform-result.json").then(({ default: json }) => {
      const view = toResultView("typeform.com", json as unknown as CheckResult);
      const ahead = view.nextSteps.find((s) => s.id === "ahead")!;
      expect(ahead.detail).toMatch(/^The AIs named you often, but first in only \d+ of the 15 answers that named you\./);
      expect(ahead.items!.length).toBeGreaterThan(0);
      for (const item of ahead.items!) expect(item.tip).toMatch(/^Named before you: [^(]+ \(\d+ answers?\)/);
      // The page shows the links under the line
      const html = renderToStaticMarkup(
        createElement(CheckView, {
          initial: toCheckView({ ...viewRow(json as unknown as CheckResult), id: "tf", domain: "typeform.com" }),
        }),
      );
      expect(html).toContain('class="step-item-links"');
    });
  });
});

describe("the built-in test engine gives the new fields", () => {
  it("keys for every provider and where the homepage says the business is", async () => {
    const suggestion = await fakeSuggestQuestions({ domain: "chlosterholz.ch" }, { delayMs: 0 });
    expect(suggestion.site?.contact).toBeDefined();
    expect(suggestion.questions.join(" ")).not.toMatch(/\bSie\b|Anbieter/);
    const result = await fakeRunCheck({ domain: "chlosterholz.ch", questions: suggestion.questions, budgetUsd: 0 }, { delayMs: 0 });
    const keys = result.answers.flatMap((a) => providersOf(a)).map((p) => p.key);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((k) => typeof k === "string" && result.summary.competitors.some((c) => c.key === k))).toBe(true);
  });
});

describe("directories with an addition in their label", () => {
  it("cylex-swiss.ch is Cylex, a place to get listed", async () => {
    const { isListingSite } = await import("@/lib/directories");
    expect(isListingSite("cylex-swiss.ch")).toBe(true);
    expect(isListingSite("www.cylex-swiss.ch")).toBe(true);
    expect(isListingSite("swiss-cylex.ch")).toBe(false);
  });
});
