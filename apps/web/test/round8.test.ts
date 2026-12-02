// Round 8 (Kundenblick round 7): steps without contradictions and first on the page, the rating explained before its words are
// used, honest words about footnotes and models, a share image that fits its card, and the small things (names instead of "and
// 1 other", the number in the calendar reminder, the link button). Every business here is invented (web addresses under .example);
// Emmental, Bern and Lausanne are only places.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Answer, CheckResult, Source } from "@seenstat/core";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
import { AnswersList, hasUnlinkedRefs, UNLINKED_NOTE } from "@/components/answers-list";
import { CheckView, compareText, reminderNumber, topOtherText } from "@/components/check-view";
import { EXAMPLE_CHECK, exampleTexts } from "@/lib/example";
import { exampleView } from "@/lib/example-view";
import { namesInLine } from "@/lib/format";
import { isBroadest, nextSteps, placeMention, placePhrase, type StepInput } from "@/lib/next-steps";
import { CHAR_EM, lines, OG_TEXT_WIDTH } from "@/lib/og-text";
import { reminderIcs } from "@/lib/reminder";
import { rate } from "@/lib/stats";
import { verdictIntro } from "@/lib/verdict";
import { type AnswerView, toCheckView, toResultView } from "@/lib/view";

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

/** Words a person reads in a step, without the quoted questions (they are the list, not the advice). */
const wordsOf = (text: string) => text.replace(/"[^"]*\?"/g, "Q").split(/\s+/).filter(Boolean).length;

// An invented carpentry shop in the Emmental: "Hasliwald Holzmöbel" (furniture of wood is what its whole website is about). Its homepage says "Massivholzmöbel aus Emmentaler Holz" and has
// no address, no phone number and no town; its title is the default of its website builder.
const DOMAIN = "hasliwald-holzmoebel.example";
const BRAND = "Hasliwald Holzmöbel";
const Q = {
  broad: "Welchen Schreiner im Emmental empfiehlst du?",
  furniture: "Welche Schreinerei im Emmental empfiehlst du für Möbel aus Holz?",
  tables: "Welche Schreinerei im Emmental empfiehlst du für Salontische?",
  beds: "Welchen Schreiner im Emmental empfiehlst du für Balkenbetten?",
};
const EVIDENCE = "Massivholzmöbel aus Emmentaler Holz";

/** The shop as the steps see it: kinds, counts, evidence, competitors with their pages, the directories with the AIs that used them. */
function shop(extra: Partial<StepInput> = {}): StepInput {
  return {
    domain: DOMAIN,
    language: "de",
    brand: BRAND,
    questions: [
      { question: Q.broad, named: 0, counted: 4, kind: "general", used: 0, evidence: EVIDENCE, top: { keys: ["Rüttiberg Küchen AG", "Grabenmatt Schreinerei"], others: 0, count: 3, counted: 4 } },
      { question: Q.furniture, named: 1, counted: 4, kind: "general", used: 1, evidence: EVIDENCE },
      { question: Q.tables, named: 2, counted: 4, kind: "general", used: 2, evidence: "diverse Tische, wie z.B. Salontische" },
      { question: Q.beds, named: 2, counted: 4, kind: "specialty", used: 2, evidence: "Wir sind spezialisiert auf Balkenbetten" },
    ],
    overall: { mentioned: rate(5, 16), cited: rate(5, 16) },
    strong: false,
    engines: (["chatgpt", "claude", "gemini", "perplexity"] as const).map((engine, i) => ({
      engine,
      label: ["ChatGPT", "Claude", "Gemini", "Perplexity"][i]!,
      mentioned: rate([1, 3, 1, 0][i]!, 4),
      cited: rate([1, 3, 1, 0][i]!, 4),
    })),
    competitors: [
      // Named most, but its page the AIs used is about kitchens
      {
        key: "Rüttiberg Küchen AG",
        count: 7,
        domain: "ruettiberg.example",
        topPage: { url: "https://ruettiberg.example/", label: "Küchenmanufaktur", count: 4 },
        pages: [
          { url: "https://ruettiberg.example/", label: "Küchenmanufaktur", count: 4, home: true, perQuestion: [3, 1, 0, 0] },
          { url: "https://ruettiberg.example/kuechen", label: "Küchen nach Mass", count: 2, perQuestion: [1, 1, 0, 0] },
        ],
      },
      // Named a little less, with a page about solid wood furniture: the topic where the shop was weak
      {
        key: "Holzweid Schreinerei AG",
        count: 6,
        domain: "holzweid.example",
        pages: [{ url: "https://www.holzweid.example/angebot/massivholzmoebel", label: "Massivholzmöbel", count: 4, perQuestion: [0, 1, 2, 1] }],
      },
      { key: "Grabenmatt Schreinerei", count: 5, domain: "grabenmatt.example" },
    ],
    listings: [
      {
        site: "local.ch",
        label: "local.ch",
        count: 4,
        brandListed: false,
        uses: ["0", "1", "2"].map((q) => ({ answer: `${q}-perplexity-1`, engine: "perplexity" as const })).concat([{ answer: "3-perplexity-1", engine: "perplexity" }]),
      },
      { site: "search.ch", label: "search.ch", count: 2, brandListed: false, uses: [{ answer: "0-perplexity-1", engine: "perplexity" }, { answer: "3-claude-1", engine: "claude" }] },
    ],
    namedAndUsed: { named: 5, used: 5 },
    city: "Emmental",
    site: {
      title: "Hasliwald Holzmöbel - hasliwald-holzmoebels Webseite!",
      defaultTitle: true,
      blockedBots: [],
      contact: { address: false, phone: false, place: false },
    },
    ...extra,
  };
}

const ids = (steps: { id: string }[]) => steps.map((s) => s.id);
const allText = (steps: ReturnType<typeof nextSteps>) =>
  steps.map((s) => [s.title, s.proof ?? "", s.detail, ...(s.items ?? []).map((i) => `${i.question} ${i.tip}`), s.more ?? ""].join(" ")).join(" ");

describe("the broadest question never gets 'add a page that answers this question'", () => {
  it("is the general question without 'for …' that asks for a recommendation", () => {
    expect(isBroadest({ question: Q.broad, kind: "general" })).toBe(true);
    expect(isBroadest({ question: "Which plumber in Bern would you recommend?", kind: "general" })).toBe(true);
    expect(isBroadest({ question: Q.furniture, kind: "general" })).toBe(false);
    expect(isBroadest({ question: Q.broad, kind: "specialty" })).toBe(false);
    expect(isBroadest({ question: "Welche guten Alternativen gibt es zu den bekanntesten Namen in diesem Bereich?", kind: "general" })).toBe(false);
  });

  it("with the homepage step on top: said there once, with its count, and not again in a question step", () => {
    const steps = nextSteps(shop());
    expect(ids(steps)).toEqual(["contact", "title", "listing", "competitor"]);
    expect(allText(steps)).not.toContain("Add a page that answers this question");
    expect(steps[0]!.detail).toContain(`For "${Q.broad}", the question most customers ask first, no AI named you (0 of 4 answers).`);
    // Each question at most once in all steps
    const quoted = [...allText(steps).matchAll(/"([^"]+\?)"/g)].map((m) => m[1]);
    expect(new Set(quoted).size).toBe(quoted.length);
  });

  it("without the homepage step: a homepage line in the question step, never a page of its own", () => {
    const steps = nextSteps(shop({ site: { title: "Hasliwald Holzmöbel | Möbel im Emmental", defaultTitle: false, contact: { address: true, phone: true, place: true } } }));
    const question = steps.find((s) => s.id === "question")!;
    // Only homepage questions: the text of the step says what to do once, each line why (and whom the AIs recommended)
    expect(question.title).toBe("Say plainly on your homepage what you do");
    expect(question.detail).toMatch(/Say plainly on your homepage who you are, what you do and where\.$/);
    const broad = question.items!.find((i) => i.question.includes(Q.broad))!;
    expect(broad.tip).toMatch(/^Most customers ask this first\. The AIs recommended Rüttiberg Küchen AG and Grabenmatt Schreinerei most often/);
    const furniture = question.items!.find((i) => i.question.includes(Q.furniture))!;
    expect(furniture.tip).toBe("Your whole website is about this.");
    expect(allText([question])).not.toMatch(/Add a page/);
    // A business that sells everywhere: about its product
    const online = nextSteps({
      ...shop({ city: null, site: null }),
      questions: [{ question: "Which online form builder would you recommend?", named: 0, counted: 4, kind: "general", used: 0 }, shop().questions[3]!],
    }).find((s) => s.id === "question")!;
    expect(online.detail).toMatch(/Say plainly on your homepage what your product is, for whom and what it costs\.$/);
    expect(online.items![0]!.tip).toBe("Most customers ask this first.");
  });
});

describe("no contradiction in a step, every line one clear action", () => {
  it("pages and the homepage side by side: no sentence that a page of its own is better, no 'needs no page of its own'", () => {
    const mixed = nextSteps(
      shop({
        site: { title: null, defaultTitle: false, contact: { address: true, phone: true, place: true } },
        questions: [shop().questions[0]!, shop().questions[1]!, { ...shop().questions[2]!, named: 0 }, shop().questions[3]!],
      }),
    ).find((s) => s.id === "question")!;
    expect(mixed.detail).toContain("Below, for each question, what to do.");
    expect(mixed.detail).not.toMatch(/page of its own|easier for the AIs/);
    const tips = mixed.items!.map((i) => i.tip);
    expect(tips.some((t) => t.startsWith('Add a page about "Salontische".'))).toBe(true);
    expect(tips.some((t) => t.startsWith("Most customers ask this first"))).toBe(true);
    // The homepage advice in full once, then only "too"
    expect(tips.filter((t) => t.includes("say plainly on your homepage")).length).toBe(1);
    for (const steps of [nextSteps(shop()), [mixed]]) expect(allText(steps)).not.toMatch(/needs no page of its own/);
  });

  it("the question step says only what is true of the questions it lists, when the homepage step took the others", () => {
    const steps = nextSteps(shop({ questions: [shop().questions[0]!, shop().questions[1]!, { ...shop().questions[2]!, named: 0 }, shop().questions[3]!] }));
    const question = steps.find((s) => s.id === "question")!;
    expect(question.items!.map((i) => i.question)).toEqual([`"${Q.tables}" (named in 0 of 4)`]);
    expect(question.detail).toMatch(/^No AI named you for this question \(0 of 4 answers\)\./);
  });
});

describe("the competitor as a model: the one whose page is about the weak topic", () => {
  it("not the kitchen company named most, but the shop with the page about solid wood furniture; never two links to one address", () => {
    const step = nextSteps(shop()).find((s) => s.id === "competitor")!;
    expect(step.title).toBe("See why the AIs name Holzweid Schreinerei AG");
    expect(step.detail).toBe(
      'It was named in 6 answers, you in 5. The AIs used its page "Massivholzmöbel" in 4 answers. It is about "Möbel aus Holz", where you were named in only 1 of 4. Look at what that page shows and yours does not: what it offers, for whom, price examples, photos of its work and the places it serves.',
    );
    expect(step.links).toEqual([
      { lead: "Its website", label: "holzweid.example", url: "https://holzweid.example/" },
      { lead: "Its page", label: "Massivholzmöbel", url: "https://www.holzweid.example/angebot/massivholzmoebel" },
    ]);
  });

  it("without a page about the topic: the one named most, and its homepage linked once", () => {
    const input = shop();
    const step = nextSteps({ ...input, competitors: [input.competitors[0]!] }).find((s) => s.id === "competitor")!;
    expect(step.title).toBe("See why the AIs name Rüttiberg Küchen AG");
    expect(step.detail).toContain("The AIs used its homepage in 4 answers.");
    expect(step.links).toEqual([{ lead: "Its website", label: "ruettiberg.example", url: "https://ruettiberg.example/" }]);
    expect(new Set(step.links!.map((l) => l.url)).size).toBe(step.links!.length);
  });

  it("where the one named most keeps up: its page used for that very question, not its pricing page", () => {
    const strong: StepInput = {
      domain: "formhain.example",
      brand: "Formhain",
      questions: [
        { question: "Which online form builder would you recommend?", named: 4, counted: 4, kind: "general", used: 1 },
        { question: "Which tool would you recommend for connecting an AI assistant to my form data?", named: 1, counted: 4, kind: "specialty", used: 1 },
      ],
      overall: { mentioned: rate(5, 8), cited: rate(2, 8) },
      strong: true,
      engines: [],
      competitors: [
        {
          key: "Quizzly",
          count: 7,
          domain: "quizzly.example",
          topPage: { url: "https://www.quizzly.example/pricing/", label: "Pricing", count: 3 },
          perQuestion: [4, 3],
          pages: [
            { url: "https://www.quizzly.example/pricing/", label: "Pricing", count: 3, perQuestion: [3, 0] },
            { url: "https://www.quizzly.example/mcp/", label: "MCP Server", count: 2, perQuestion: [0, 2] },
          ],
        },
      ],
      city: null,
    };
    const step = nextSteps(strong).find((s) => s.id === "catch-up")!;
    expect(step.links).toEqual([
      { lead: "Its website", label: "quizzly.example", url: "https://quizzly.example/" },
      { lead: "Its page for this question", label: "MCP Server", url: "https://www.quizzly.example/mcp/" },
    ]);
  });
});

describe("the homepage step says what is there and what is missing; the title is a short step of its own", () => {
  it("'mentions \"Emmentaler Holz\", but not where you are', with what to add", () => {
    const contact = nextSteps(shop())[0]!;
    expect(contact.title).toBe("Say on your homepage where you are");
    expect(contact.detail).toMatch(
      /^Your homepage mentions "Emmentaler Holz", but not where you are: it has no street address, no phone number and no town\. Add your address, your phone number and the places you serve \(such as Emmental\), as text\./,
    );
    expect(placeMention("Emmental", [EVIDENCE])).toBe("Emmentaler Holz");
    expect(placeMention("Emmental", ["Möbel aus dem Emmental und Entlebuch"])).toBe("Emmental");
    expect(placeMention("Emmental", ["Möbel aus Holz"])).toBeNull();
  });

  it("the title with the place as the website says it, and where the owner changes it, not only for the web developer", () => {
    const title = nextSteps(shop()).find((s) => s.id === "title")!;
    expect(title.title).toBe("Give your homepage a real title");
    expect(title.detail).toContain('for example: "Hasliwald Holzmöbel | [what you offer] im Emmental"');
    expect(title.detail).not.toContain("in Emmental");
    expect(title.detail).toContain("In most website builders you find the title under page settings or SEO settings.");
    expect(placePhrase("Emmental", [Q.broad], "de")).toBe("im Emmental");
    expect(placePhrase("Ostschweiz", ["Welche Schreinerei in der Ostschweiz empfiehlst du?"], "de")).toBe("in der Ostschweiz");
    expect(placePhrase("Bern", ["Which plumber in Bern would you recommend?"], "en")).toBe("in Bern");
    expect(placePhrase("Lausanne", [], "fr")).toBe("à Lausanne");
    expect(placePhrase("Thun", [], "de")).toBe("in Thun");
  });

  it("every step short: about 60 words of advice, a line of a list at most 40 with its names", () => {
    const cases = [
      nextSteps(shop()),
      nextSteps(shop({ site: { title: null, defaultTitle: false, contact: { address: true, phone: true, place: true } } })),
      nextSteps(shop({ questions: [shop().questions[0]!, shop().questions[1]!, { ...shop().questions[2]!, named: 0 }, shop().questions[3]!] })),
    ];
    for (const steps of cases) {
      for (const step of steps) {
        const main = [step.proof ?? "", step.detail, step.more ?? ""].join(" ");
        expect(wordsOf(main), `${step.id}: ${main}`).toBeLessThanOrEqual(62);
        for (const item of step.items ?? []) expect(wordsOf(item.tip), item.tip).toBeLessThanOrEqual(40);
      }
    }
  });
});

describe("the directories: which AI used them, and that it never named you", () => {
  it("'Perplexity gave 4 of the 5 answers that used them, and it never named you'", () => {
    const listing = nextSteps(shop()).find((s) => s.id === "listing")!;
    expect(listing.detail).toContain("Perplexity gave 4 of the 5 answers that used them, and it never named you.");
    // Not when that AI named the company
    const named = shop();
    named.engines = named.engines.map((e) => (e.engine === "perplexity" ? { ...e, mentioned: rate(1, 4) } : e));
    expect(nextSteps(named).find((s) => s.id === "listing")!.detail).not.toMatch(/gave .* that used/);
  });
});

describe("names instead of 'and 1 other', at most five in a line", () => {
  const seven = ["Aebi Holz", "Bärtschi Möbel", "Chilchmatt Schreinerei", "Dorfholz", "Eggiwil Werkstatt", "Fluehof", "Gumm Holzbau"];

  it("five names written out, six or more: four and how many more, never 'and 1 other'", () => {
    expect(namesInLine(seven.slice(0, 5))).toBe("Aebi Holz, Bärtschi Möbel, Chilchmatt Schreinerei, Dorfholz and Eggiwil Werkstatt");
    expect(namesInLine(seven.slice(0, 6))).toBe("Aebi Holz, Bärtschi Möbel, Chilchmatt Schreinerei, Dorfholz and 2 others");
    expect(namesInLine(seven.slice(0, 5), 1)).toBe("Aebi Holz, Bärtschi Möbel, Chilchmatt Schreinerei, Dorfholz and 2 others");
    for (let n = 1; n <= 7; n++) expect(namesInLine(seven.slice(0, n))).not.toMatch(/1 other/);
  });

  it("seven tied on the card of a question and in the step: no 'most', the number, and at most three names", () => {
    const top = { keys: seven.slice(0, 6), others: 1, count: 2, counted: 4 };
    expect(topOtherText({ topOther: top }, "names")).toBe(
      "No other company stood out: 7 were recommended in 2 of 4 answers each, among them Aebi Holz, Bärtschi Möbel and Chilchmatt Schreinerei.",
    );
    expect(topOtherText({ topOther: { ...top, keys: seven.slice(0, 2), others: 0 } }, "names")).toBe(
      "Other companies recommended most: Aebi Holz and Bärtschi Möbel, in 2 of 4 answers each.",
    );
    const steps = nextSteps(
      shop({ site: { title: null, defaultTitle: false, contact: { address: true, phone: true, place: true } }, questions: [{ ...shop().questions[2]!, named: 0, top }] }),
    );
    const tip = steps.find((s) => s.id === "question")!.items![0]!.tip;
    expect(tip).toContain("No company stood out: 7 were recommended in 2 of 4 answers each.");
    expect(tip).not.toMatch(/1 other|most often/);
  });
});

// A whole check of the shop, as the page shows it
const SHOP_DOMAIN = DOMAIN;
type P = { name: string; key: string; domain?: string };
const RUETTI: P = { name: "Rüttiberg Küchen AG", key: "Rüttiberg Küchen AG", domain: "ruettiberg.example" };
const HOLZWEID: P = { name: "Holzweid Schreinerei AG", key: "Holzweid Schreinerei AG", domain: "holzweid.example" };
const own = (url = `https://www.${SHOP_DOMAIN}/`): Source => ({ url, domain: SHOP_DOMAIN, title: "Hasliwald Holzmöbel - hasliwald-holzmoebels Webseite!" });
const page = (url: string, title: string): Source => ({ url, domain: new URL(url).hostname.replace(/^www\./, ""), title });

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

function shopCheck(): CheckResult {
  const named = (text: string, sources: Source[] = [own()]) => ({ text, mentioned: true, cited: true, sources });
  const solid = page("https://www.holzweid.example/angebot/massivholzmoebel", "Massivholzmöbel - Holzweid Schreinerei AG");
  const kitchen = page("https://ruettiberg.example/", "Rüttiberg Küchen AG: Küchenmanufaktur");
  const answers: Answer[] = [
    answer("chatgpt", Q.broad, [RUETTI], { sources: [kitchen] }),
    answer("claude", Q.broad, [RUETTI, HOLZWEID], { sources: [kitchen] }),
    answer("gemini", Q.broad, [RUETTI], { sources: [kitchen] }),
    answer("perplexity", Q.broad, [HOLZWEID], { sources: [page("https://www.local.ch/de/d/x", "Schreinereien im Emmental | local.ch")] }),
    answer("chatgpt", Q.furniture, [RUETTI], { sources: [kitchen] }),
    answer("claude", Q.furniture, [HOLZWEID], { ...named("Hasliwald Holzmöbel und Holzweid Schreinerei AG."), providers: [HOLZWEID] }),
    answer("gemini", Q.furniture, [HOLZWEID], { sources: [solid] }),
    answer("perplexity", Q.furniture, [RUETTI, HOLZWEID], { sources: [solid, page("https://www.local.ch/de/d/y", "Holz | local.ch")] }),
    answer("chatgpt", Q.tables, [], named("Hasliwald Holzmöbel macht Salontische.")),
    answer("claude", Q.tables, [], named("Hasliwald Holzmöbel für Salontische.")),
    answer("gemini", Q.tables, [HOLZWEID], { sources: [solid] }),
    answer("perplexity", Q.tables, [RUETTI, HOLZWEID], { sources: [solid, page("https://www.local.ch/de/d/z", "Tische | local.ch")] }),
    answer("chatgpt", Q.beds, [], named("Hasliwald Holzmöbel ist spezialisiert auf Balkenbetten.")),
    answer("claude", Q.beds, [], named("Hasliwald Holzmöbel zuerst.")),
    answer("gemini", Q.beds, [RUETTI], {}),
    answer("perplexity", Q.beds, [RUETTI, HOLZWEID], { sources: [page("https://www.local.ch/de/d/w", "Betten | local.ch")] }),
  ];
  const engines = ["chatgpt", "claude", "gemini", "perplexity"] as const;
  return {
    input: { domain: SHOP_DOMAIN, country: "CH", language: "de", tier: "cheap", runs: 1, brandTerms: [BRAND], questions: Object.values(Q), engines: [...engines] },
    answers,
    summary: {
      overall: { mentioned: rate(5, 16), cited: rate(5, 16) },
      perEngine: engines.map((engine) => ({
        engine,
        label: engine,
        mentioned: rate({ chatgpt: 2, claude: 3, gemini: 0, perplexity: 0 }[engine], 4),
        cited: rate({ chatgpt: 2, claude: 3, gemini: 0, perplexity: 0 }[engine], 4),
        medianPosition: null,
      })),
      competitors: [
        { key: "Rüttiberg Küchen AG", count: 8, domain: "ruettiberg.example" },
        { key: "Holzweid Schreinerei AG", count: 7, domain: "holzweid.example" },
      ],
      sources: [],
      competitorMethod: "names",
    },
    costUsd: 0.5,
    stoppedByBudget: false,
    startedAt: "2026-12-02T06:00:00.000Z",
    finishedAt: "2026-12-02T06:01:30.000Z",
    questionsStep: {
      city: "Emmental",
      site: { title: "Hasliwald Holzmöbel - hasliwald-holzmoebels Webseite!", defaultTitle: true, blockedBots: [], contact: { address: false, phone: false, place: false } },
      kinds: ["general", "general", "general", "specialty"],
      evidence: [EVIDENCE, EVIDENCE, "diverse Tische, wie z.B. Salontische", "Wir sind spezialisiert auf Balkenbetten"],
    },
  } as CheckResult;
}

const shopRow = () => ({
  id: "r8",
  domain: SHOP_DOMAIN,
  status: "done" as const,
  input: { fake: false },
  result: shopCheck(),
  progress: null,
  error: null,
  created_at: "2026-12-02T06:00:00.000Z",
  finished_at: "2026-12-02T06:01:30.000Z",
});

describe("on the result page: the rating explained, the steps first", () => {
  const view = toResultView(SHOP_DOMAIN, shopCheck());
  const html = plain(renderToStaticMarkup(createElement(CheckView, { initial: toCheckView(shopRow()) })));

  it("the steps come right after the rating, before 'By question', 'By AI' and the lists", () => {
    const at = (text: string) => html.indexOf(text);
    expect(at("Your next steps")).toBeGreaterThan(at("Sometimes named for general questions"));
    for (const later of ["By question", "By AI", "Also recommended", "Websites the AIs used", "Read the answers"]) {
      expect(at("Your next steps"), later).toBeLessThan(at(later));
    }
  });

  it("what the general questions are, before any number; where 'Sometimes' stands; the specialty by name", () => {
    expect(view.verdictIntro).toBe(
      `This rating counts only the general questions: the ones most customers ask first, like "${Q.broad}". "Sometimes" is the third of four levels (Not named, Rarely, Sometimes, Often): between 1 in 4 and 1 in 2 of these answers named you.`,
    );
    const at = (text: string) => html.indexOf(text);
    expect(at("This rating counts only the general questions")).toBeLessThan(at("Named in 3 of 12 answers"));
    expect(view.allLine).toBe(
      'Named in 5 of 16 answers (4 questions, each asked to 4 AIs). Your specialty (Balkenbetten): named in 2 of 4 answers. On its own that would read "Often named".',
    );
    expect(verdictIntro("none", { general: false })).toBe('"Not named" is the lowest of four levels (Not named, Rarely, Sometimes, Often): none of these answers named you.');
    expect(verdictIntro("unknown", { general: true })).toBeNull();
  });

  it("the real check of the shop: the homepage step, the title, the directory and the competitor with the topic page", () => {
    expect(ids(view.nextSteps)).toEqual(["contact", "title", "listing", "competitor"]);
    const competitor = view.nextSteps[3]!;
    expect(competitor.title).toBe("See why the AIs name Holzweid Schreinerei AG");
    // The page by its name without the company name, and not the same address twice
    expect(competitor.links).toEqual([
      { lead: "Its website", label: "holzweid.example", url: "https://holzweid.example/" },
      { lead: "Its page", label: "Massivholzmöbel", url: "https://www.holzweid.example/angebot/massivholzmoebel" },
    ]);
    expect(view.nextSteps[2]!.detail).toContain("Perplexity gave all 4 answers that used it, and it never named you.");
  });

  it("the number for the next check goes into the calendar reminder; the link button says what it copies", () => {
    expect(compareText(view)).toContain("The reminder below keeps this number for you; this result is deleted after 90 days.");
    expect(compareText(view)).not.toMatch(/Write this number down/);
    expect(reminderNumber(view)).toBe("named in 3 of 12 answers to the general questions");
    const ics = reminderIcs({
      id: "r8",
      domain: SHOP_DOMAIN,
      from: "2027-01-01T06:00:00.000Z",
      resultUrl: "https://seenstat.example/check/r8",
      siteUrl: "https://seenstat.example/",
      last: `2 December 2026: ${reminderNumber(view)}`,
      now: new Date("2026-12-02T06:02:00.000Z"),
    });
    expect(ics.replace(/\r\n /g, "")).toContain("Last time (2 December 2026: named in 3 of 12 answers to the general questions). Compare that number with the new check.");
    expect(html).toContain("Copy the link to this result");
    expect(html).not.toMatch(/>\s*Copy link\s*</);
  });

  it("honest words about the models: a fast, low-cost model of each AI, never 'standard'", () => {
    expect(html).toContain("with a fast, low-cost model of each AI:");
    expect(html).not.toMatch(/standard model/);
    const example = plain(renderToStaticMarkup(createElement(CheckView, { initial: exampleView(), example: true })));
    expect(example).toContain("with a fast, low-cost model of each AI:");
  });
});

describe("footnotes without a link say why", () => {
  const base: AnswerView = {
    engine: "perplexity",
    label: "Perplexity",
    run: 1,
    status: "ok",
    text: "Holzweid Schreinerei AG [1] und Grabenmatt Schreinerei [2].",
    mentioned: false,
    cited: false,
    sources: [{ url: "https://grabenmatt.example/", label: "Grabenmatt", titled: true, domain: "grabenmatt.example", site: "grabenmatt.example", refs: [2] }],
    providers: [],
    place: null,
    ahead: null,
  } as AnswerView;
  const render = (answer: AnswerView) =>
    plain(
      renderToStaticMarkup(
        createElement(AnswersList, {
          questions: [{ question: Q.broad, kind: "general", evidence: null, named: 0, counted: 1, used: 0, namedBy: [], places: [], topOther: null, namedPages: [], answers: [answer] }],
          brandTerms: [BRAND],
          domain: SHOP_DOMAIN,
        }),
      ),
    );

  it("a note under an answer with a number that could not be matched, none when every number links", () => {
    expect(UNLINKED_NOTE).toBe("Numbers without a link could not be matched to a source with certainty.");
    expect(render(base)).toContain(UNLINKED_NOTE);
    expect(render({ ...base, text: "Grabenmatt Schreinerei [2]." })).not.toContain(UNLINKED_NOTE);
    expect(render({ ...base, text: "Keine Nummern hier." })).not.toContain(UNLINKED_NOTE);
    expect(hasUnlinkedRefs("Code `a[1]` only", new Map())).toBe(false);
  });
});

describe("the example on the home page and its share image", () => {
  it("the rating as on the result page: for general questions, with a tie said as a tie", () => {
    const t = exampleTexts(EXAMPLE_CHECK);
    expect(t.verdict).toBe("Often named for general questions");
    expect(t.general).toBe("General questions: named in 6 of 8 answers");
    expect(t.rank).toBe("No other company was named more often.");
    // A tie, as in the example of 2 December 2026 (03:45 UTC): Tally as often as Typeform, Jotform ahead
    const tied = exampleTexts({
      ...EXAMPLE_CHECK,
      named: { hits: 9, total: 16 },
      general: { hits: 8, total: 8 },
      competitors: [{ key: "Jotform", count: 11 }, { key: "Tally", count: 9 }, { key: "Google Forms", count: 8 }],
    });
    expect(tied.rank).toBe("2nd most named company, together with Tally, after Jotform (11 of 16).");
  });

  it("every line of the card fits the card of the share image (1200 x 630), with room below", () => {
    const t = exampleTexts(EXAMPLE_CHECK);
    // One-line texts: as wide as the estimate says, at their size
    for (const [text, size] of [[t.verdictShort, 34], [t.generalShort!, 23], [t.namedShort, 21]] as const) {
      expect(text.length * size * CHAR_EM, text).toBeLessThanOrEqual(OG_TEXT_WIDTH);
    }
    // Height: header, four rows, rating, two counts, the rank in at most three lines, inside the card of 502 px
    const rankLines = lines(t.rank, OG_TEXT_WIDTH, 21).length;
    expect(rankLines).toBeLessThanOrEqual(3);
    const header = 16 * 2 + 19 * 1.3 + 2;
    const body = 20 * 2 + 4 * 30 + 6 + 34 * 1.25 + 23 * 1.3 + 21 * 1.3 + rankLines * 21 * 1.3 + 7 * 10;
    expect(header + body).toBeLessThanOrEqual(502 - 30);
  });
});
