import { describe, expect, it } from "vitest";
import { ownRules } from "./domain";
import { NAMES_MODEL } from "./models";
import {
  bestSpelling,
  cleanProviders,
  displayName,
  estimateNamesCallUsd,
  isOwnProvider,
  NAMES_ANSWERS_PER_CALL,
  NAMES_SOURCES_PER_ANSWER,
  NAMES_TEXT_CHARS,
  namesCallMaxUsd,
  nameKey,
  namesReserveUsd,
  namesPrompt,
  ownProductDomains,
  parseNames,
  providersFromDomains,
  readProviderNames,
  showsOwnProduct,
  writtenAsOwnProduct,
} from "./names";
import { completion, fakeFetch, isNamesCall, jsonResponse, namesItems, namesReply, TEST_KEY } from "./test-helpers";
import type { Answer } from "./types";

const answer = (more: Partial<Answer>): Answer => ({
  engine: "chatgpt",
  model: "openai/gpt-6-luna",
  question: "Which project tool do you recommend for a small agency?",
  run: 1,
  status: "ok",
  text: "",
  mentioned: false,
  cited: false,
  position: null,
  providerDomains: [],
  sources: [],
  costUsd: 0.03,
  durationMs: 1000,
  ...more,
});

const rules = { hostRules: ownRules("basecamp.com"), brandTerms: ["Basecamp"] };

describe("nameKey", () => {
  it("ignores case, accents, spaces, punctuation, legal forms and a written-out web address", () => {
    expect(nameKey("Asana, Inc.")).toBe("asana");
    expect(nameKey("Click Up")).toBe(nameKey("ClickUp"));
    expect(nameKey("Monday.com")).toBe("monday");
    expect(nameKey("https://www.monday.com/")).toBe("monday");
    expect(nameKey("Schreinerei Kälin AG")).toBe("schreinereikalin");
    expect(nameKey("Brunn & Hofer GmbH")).toBe("brunnandhofer");
    expect(nameKey("Acme S.A.")).toBe("acme");
    expect(nameKey("The Wood Factory")).toBe("woodfactory");
    expect(nameKey("acme.co.uk")).toBe("acme");
    // A single word stays, even when it looks like a legal form.
    expect(nameKey("AG")).toBe("ag");
  });
});

describe("cleanProviders", () => {
  it("keeps a domain only when the answer text or its sources show it, and finds the site of a plain name in them", () => {
    const a = answer({
      text: "Try **Asana**, monday.com or ClickUp. Teamwork.com is built for agencies.",
      sources: [{ url: "https://asana.com/pricing", domain: "asana.com", title: "Pricing" }],
    });
    const providers = cleanProviders(
      [
        { name: "Asana", domain: "" },
        { name: "monday.com", domain: "monday.com" },
        { name: "ClickUp", domain: "clickup.com" }, // guessed: clickup.com is neither in the text nor in the sources
        { name: "Teamwork.com", domain: "" },
      ],
      a,
      rules,
    );
    expect(providers).toEqual([
      { name: "Asana", domain: "asana.com" },
      { name: "monday.com", domain: "monday.com" },
      { name: "ClickUp" },
      { name: "Teamwork.com", domain: "teamwork.com" },
    ]);
  });

  it("drops platforms, the own company (by brand, brand with a version, domain label and own domain) and repeats", () => {
    const a = answer({ text: "Basecamp 4, basecamp.com, Trello (trello.com), G2 and Reddit say Trello, trello.com." });
    const providers = cleanProviders(
      [
        { name: "Basecamp" },
        { name: "Basecamp 4" },
        { name: "Basecamp HQ", domain: "basecamp.com" },
        { name: "G2", domain: "g2.com" },
        { name: "Reddit" },
        { name: "Trello", domain: "trello.com" },
        { name: "trello" },
        { name: "Trello Boards", domain: "trello.com" },
        { name: "   " },
        { name: 42 },
        { name: "A sentence that is far too long to be the name of any provider at all here" },
      ],
      a,
      rules,
    );
    expect(providers).toEqual([{ name: "Trello", domain: "trello.com" }]);
  });

  it("drops names with coarse words, phone numbers or e-mail addresses", () => {
    const a = answer({ text: "Trello, Scam Plumbing, Joe 0800 555 0100, joe@example.org" });
    const providers = cleanProviders([{ name: "Trello" }, { name: "Scam Plumbing" }, { name: "Joe 0800 555 0100" }, { name: "joe@example.org" }, { name: "Crooks and Idiots Ltd" }], a, rules);
    expect(providers).toEqual([{ name: "Trello" }]);
  });

  it("keeps a provider whose site is a platform, without that domain", () => {
    const a = answer({ text: "GitHub Projects (github.com) works for developers." });
    expect(cleanProviders([{ name: "GitHub Projects", domain: "github.com" }], a, rules)).toEqual([{ name: "GitHub Projects" }]);
  });

  it("knows the own company in all its forms", () => {
    expect(isOwnProvider("Basecamp", undefined, rules)).toBe(true);
    expect(isOwnProvider("basecamp.com", undefined, rules)).toBe(true);
    expect(isOwnProvider("Something", "help.basecamp.com", rules)).toBe(true);
    expect(isOwnProvider("Basecamp 4", undefined, rules)).toBe(true);
    expect(isOwnProvider("Campfire", undefined, rules)).toBe(false);
    const swiss = { hostRules: ownRules("talmatter-tannenholzmoebel.ch"), brandTerms: ["Talmatter Tannenholzmöbel"] };
    expect(isOwnProvider("Talmatter Tannenholzmöbel", undefined, swiss)).toBe(true);
    expect(isOwnProvider("talmatter tannenholzmoebel", undefined, swiss)).toBe(true);
    expect(isOwnProvider("Schreinerei Emmental", undefined, swiss)).toBe(false);
  });

  it("builds providers from the domains of an answer the name step did not cover", () => {
    expect(providersFromDomains(answer({ providerDomains: ["monday.com", "docs.monday.com", "basecamp.com", "asana.com"] }), rules)).toEqual([
      { name: "monday.com", domain: "monday.com" },
      { name: "asana.com", domain: "asana.com" },
    ]);
  });
});

describe("own products", () => {
  // An invented form builder and its own video product, like typeform.com and VideoAsk in a real check on 2026-12-02.
  const formwerk = { hostRules: ownRules("formwerk.com"), brandTerms: ["Formwerk"] };
  const video = answer({
    question: "Which online form tool would you recommend for collecting video and audio responses?",
    text: "**Frageclip** (by Formwerk) is the best fit for video answers. Formwerk itself also takes audio. Youform has a free plan.",
    sources: [{ url: "https://www.frageclip.com/", domain: "frageclip.com", title: "Frageclip | Video forms" }],
  });

  it("knows a product the answer writes as the company's, in so many words", () => {
    expect(writtenAsOwnProduct(video.text ?? "", "Frageclip", ["Formwerk"])).toBe(true);
    expect(writtenAsOwnProduct("Formwerk's Frageclip records video.", "Frageclip", ["Formwerk"])).toBe(true);
    expect(writtenAsOwnProduct("Frageclip von Formwerk nimmt Videos auf.", "Frageclip", ["Formwerk"])).toBe(true);
    expect(writtenAsOwnProduct("Frageclip is a cheaper alternative to Formwerk.", "Frageclip", ["Formwerk"])).toBe(false);
    expect(writtenAsOwnProduct("Youform, by contrast, is free.", "Youform", ["Formwerk"])).toBe(false);
  });

  it("takes the mark of the model only when the answer shows it: one sentence with both, or a source title", () => {
    expect(showsOwnProduct(answer({ text: "Frageclip is the video tool of Formwerk." }), "Frageclip", undefined, formwerk)).toBe(true);
    expect(showsOwnProduct(answer({ text: "Use Frageclip.", sources: [{ url: "https://frageclip.com/", domain: "frageclip.com", title: "Frageclip by Formwerk" }] }), "Frageclip", "frageclip.com", formwerk)).toBe(true);
    // Another sentence, another line, or no sign at all: not taken.
    expect(showsOwnProduct(answer({ text: "Use Frageclip.\nFormwerk is good too." }), "Frageclip", undefined, formwerk)).toBe(false);
    expect(showsOwnProduct(answer({ text: "Use Youform." }), "Youform", undefined, formwerk)).toBe(false);
  });

  it("leaves the company's own products out of the providers and keeps a competitor the model marked without a sign", () => {
    const found = { keys: new Set<string>(), sites: new Set<string>(), names: [] as Array<{ name: string; domain?: string }> };
    const providers = cleanProviders([{ name: "Frageclip", domain: "", own: true }, { name: "Youform", own: true }, { name: "Formwerk", own: true }], video, formwerk, found);
    expect(providers).toEqual([{ name: "Youform" }]);
    expect(found.names).toEqual([{ name: "Frageclip", domain: "frageclip.com" }]);
    // Written as "(by Formwerk)", the product is the company's also when the model did not mark it.
    expect(cleanProviders([{ name: "Frageclip", own: false }], video, formwerk)).toEqual([]);
  });

  it("takes the company's products out of the place of the company: second behind its own product is first", () => {
    const own = ownRules("formwerk.com");
    expect(ownProductDomains({ providerDomains: ["frageclip.com", "formwerk.com", "youform.com"], position: 2 }, ["frageclip.com"], own)).toEqual({ providerDomains: ["formwerk.com", "youform.com"], position: 1 });
    expect(ownProductDomains({ providerDomains: ["youform.com", "help.frageclip.com"], position: null }, ["frageclip.com"], own)).toEqual({ providerDomains: ["youform.com"], position: null });
    expect(ownProductDomains({ providerDomains: ["youform.com", "formwerk.com"], position: 2 }, [], own)).toEqual({ providerDomains: ["youform.com", "formwerk.com"], position: 2 });
  });

  it("tells the call the checked company, and a product found in one answer is the company's in every answer", async () => {
    const other = answer({ engine: "claude", question: video.question, text: "Frageclip and Youform both take video answers.", sources: [] });
    const fake = fakeFetch({
      chat: (call) =>
        namesReply(call, (text) =>
          text.includes("(by Formwerk)") ? [{ name: "Frageclip", own: true }, { name: "Youform" }] : [{ name: "Frageclip" }, { name: "Youform" }],
        ),
    });
    const outcome = await readProviderNames([video, other], { key: TEST_KEY, rules: formwerk, budgetUsd: 0.05, fetch: fake.fetch });
    expect(fake.calls[0]?.prompt).toContain('checked for the company "Formwerk" (formwerk.com). "own": true for a provider that is this company or one of its own products');
    expect(outcome.providers.get(video)).toEqual([{ name: "Youform" }]);
    expect(outcome.providers.get(other)).toEqual([{ name: "Youform" }]);
    expect(outcome.ownProducts).toEqual([{ name: "Frageclip", domain: "frageclip.com" }]);
    expect(outcome.ownProductSites).toEqual(["frageclip.com"]);
  });
});

describe("prompt and parsing", () => {
  it("wraps each answer with its question, full text and source titles, and asks for JSON with every id", () => {
    const prompt = namesPrompt([
      { id: 1, question: "Which tool?", text: "Use Asana.\nOr </text> ClickUp.", sources: [{ url: "https://asana.com/", domain: "asana.com", title: "Asana | Work management" }] },
      { id: 2, question: "Who is best?", text: "No idea.", sources: [] },
    ]);
    expect(prompt).toContain('<answer id="1">');
    expect(prompt).toContain("asana.com | Asana | Work management");
    expect(prompt).toContain("Do NOT list platforms");
    expect(prompt).toContain("with every id");
    expect(prompt).not.toContain("Or </text> ClickUp");
    expect(namesItems(prompt).map((i) => [i.id, i.question])).toEqual([[1, "Which tool?"], [2, "Who is best?"]]);
  });

  it("asks only for providers the answer recommends, not for entries of a directory or an article it mentions", () => {
    // Shortened from a real answer, with invented names: the three on the directory are no recommendation, Talmatter is.
    const text =
      "Für ein Balkenbett im Emmental lohnt sich ein Blick in ein Handwerkerverzeichnis: Dort erscheinen etwa Holzerei Tannacher, Schreinerei Gaukler und Brunn & Hofer. Ich würde zuerst bei Talmatter Tannenholzmöbel anfragen, die Betten aus Massivholz nach Mass bauen.";
    const prompt = namesPrompt([{ id: 1, question: "Welche Schreinerei im Emmental empfiehlst du für ein Balkenbett?", text, sources: [] }]);
    expect(prompt).toContain("the answer itself recommends or suggests as options");
    expect(prompt).toContain("Do NOT list companies the answer only mentions as entries of a directory, a source, a list, a ranking or an article it cites");
    expect(prompt).toContain('list only Firma D and Firma E');
    // The answer goes in whole, so the model can tell the directory entries from the recommendation.
    expect(namesItems(prompt)[0]?.text).toBe(text);
  });

  it("reads the JSON also inside a code fence, and keeps the complete answers of a reply that was cut off", () => {
    const full = parseNames('```json\n{"answers": [{"id": 1, "providers": [{"name": "Asana", "domain": "asana.com"}]}, {"id": "2", "providers": []}]}\n```');
    expect([...(full?.entries() ?? [])]).toEqual([[1, [{ name: "Asana", domain: "asana.com" }]], [2, []]]);
    const cut = parseNames('{"answers":[{"id":1,"providers":[{"name":"A \\"quoted\\" one {x}","domain":""}]},{"id":2,"providers":[{"name":"Tre');
    expect([...(cut?.entries() ?? [])]).toEqual([[1, [{ name: 'A "quoted" one {x}', domain: "" }]]]);
    expect(parseNames("no json here")).toBeNull();
    expect(parseNames('{"other": 1}')).toBeNull();
  });

  it("reserves at least the most a call can cost, for answers of any length", () => {
    const longest = Array.from({ length: 16 }, (_, i) => ({
      id: i + 1,
      question: "q".repeat(500),
      text: "x".repeat(NAMES_TEXT_CHARS * 2),
      sources: Array.from({ length: NAMES_SOURCES_PER_ANSWER + 5 }, (_, j) => ({ url: `https://s${j}.com/`, domain: `s${j}.com`, title: "t".repeat(120) })),
    }));
    expect(namesCallMaxUsd(longest)).toBeLessThanOrEqual(namesReserveUsd(16));
    expect(namesCallMaxUsd(longest)).toBeGreaterThan(estimateNamesCallUsd(longest));
    // A free check of 16 answers keeps about 1.5 cents free for this step.
    expect(namesReserveUsd(16)).toBeLessThan(0.02);
    expect(namesReserveUsd(25)).toBeGreaterThan(namesReserveUsd(20));
  });

  it("estimates a free check of 16 answers at well under a cent", () => {
    const items = Array.from({ length: 16 }, (_, i) => ({ id: i + 1, question: "Which tool do you recommend?", text: "x".repeat(3000), sources: [] }));
    const estimate = estimateNamesCallUsd(items);
    expect(estimate).toBeGreaterThan(0.002);
    expect(estimate).toBeLessThan(0.008);
  });
});

describe("readProviderNames", () => {
  const texts = [
    answer({ text: "I recommend Asana and monday.com. ClickUp is good too.", sources: [{ url: "https://asana.com/", domain: "asana.com", title: "Asana" }] }),
    answer({ engine: "claude", text: "Teamwork.com or Basecamp.", providerDomains: ["teamwork.com"] }),
  ];

  it("makes ONE call without web search, with structured output, and returns cleaned providers per answer and the cost", async () => {
    const fake = fakeFetch({
      chat: (call) =>
        namesReply(call, (text) =>
          text.includes("Asana")
            ? [{ name: "Asana" }, { name: "monday.com", domain: "monday.com" }, { name: "ClickUp" }]
            : [{ name: "Teamwork.com", domain: "teamwork.com" }, { name: "Basecamp" }],
        ),
    });
    const outcome = await readProviderNames(texts, { key: TEST_KEY, rules, budgetUsd: 0.05, fetch: fake.fetch });
    expect(fake.calls).toHaveLength(1);
    const call = fake.calls[0]!;
    expect(call.model).toBe(NAMES_MODEL);
    expect(call.plugins).toBeUndefined();
    expect(call.body.temperature).toBe(0);
    expect((call.body.response_format as { type?: string }).type).toBe("json_schema");
    expect(isNamesCall(call)).toBe(true);
    expect(outcome.providers.get(texts[0]!)).toEqual([{ name: "Asana", domain: "asana.com" }, { name: "monday.com", domain: "monday.com" }, { name: "ClickUp" }]);
    expect(outcome.providers.get(texts[1]!)).toEqual([{ name: "Teamwork.com", domain: "teamwork.com" }]);
    expect(outcome).toMatchObject({ costUsd: 0.001, calls: 1, problem: null });
  });

  it("splits big checks into calls of at most NAMES_ANSWERS_PER_CALL answers", async () => {
    const many = Array.from({ length: NAMES_ANSWERS_PER_CALL + 5 }, (_, i) => answer({ text: `Answer ${i} names Asana.` }));
    const fake = fakeFetch({ chat: (call) => namesReply(call, () => [{ name: "Asana" }]) });
    const outcome = await readProviderNames(many, { key: TEST_KEY, rules, budgetUsd: 1, fetch: fake.fetch });
    expect(fake.calls).toHaveLength(2);
    expect(outcome.providers.size).toBe(many.length);
    expect(outcome.costUsd).toBe(0.002);
  });

  it("sends nothing when the budget does not cover the most the call can cost", async () => {
    const fake = fakeFetch({ chat: (call) => namesReply(call, () => []) });
    const outcome = await readProviderNames(texts, { key: TEST_KEY, rules, budgetUsd: 0.0001, fetch: fake.fetch });
    expect(fake.calls).toHaveLength(0);
    expect(outcome.providers.size).toBe(0);
    expect(outcome.problem).toContain("budget");
  });

  it("reports a failed call without the key, counts what was charged and leaves the answers unread", async () => {
    const denied = fakeFetch({ chat: () => jsonResponse({ error: { code: 400, message: `response_format unsupported for ${TEST_KEY}` }, usage: { cost: 0.0002 } }, 400) });
    const outcome = await readProviderNames(texts, { key: TEST_KEY, rules, budgetUsd: 0.05, fetch: denied.fetch });
    expect(outcome.providers.size).toBe(0);
    expect(outcome.costUsd).toBe(0.0002);
    expect(outcome.problem).toContain("failed");
    expect(outcome.problem).not.toContain(TEST_KEY);

    const prose = fakeFetch({ chat: () => jsonResponse(completion("Sorry, I cannot do that.", { cost: 0.0004 })) });
    const nothing = await readProviderNames(texts, { key: TEST_KEY, rules, budgetUsd: 0.05, fetch: prose.fetch });
    expect(nothing.providers.size).toBe(0);
    expect(nothing.problem).toContain("no usable JSON");
  });

  it("counts the most it can cost for a call that timed out after sending, and never sends it again", async () => {
    const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" });
    const fake = fakeFetch({ chat: () => {
      throw timeout;
    } });
    const outcome = await readProviderNames(texts, { key: TEST_KEY, rules, budgetUsd: 0.05, fetch: fake.fetch });
    expect(fake.calls).toHaveLength(1);
    expect(outcome.costUsd).toBe(namesCallMaxUsd(texts.map((a, i) => ({ id: i + 1, question: a.question, text: a.text ?? "", sources: a.sources }))));
    expect(outcome.problem).toContain("failed");
  });

  it("uses the free model without structured output in the sandbox", async () => {
    const fake = fakeFetch({ chat: (call) => namesReply(call, () => [{ name: "Asana" }], 0.5) });
    const outcome = await readProviderNames(texts, { key: TEST_KEY, rules, budgetUsd: 0.0001, sandbox: true, fetch: fake.fetch });
    expect(fake.calls[0]?.model).not.toBe(NAMES_MODEL);
    expect(fake.calls[0]?.body.response_format).toBeUndefined();
    expect(outcome.costUsd).toBe(0);
    expect(outcome.providers.size).toBe(2);
  });
});

describe("names fit to show", () => {
  it("gives a name in small letters capitals and its legal form in the usual spelling", () => {
    expect(displayName("kerbwerk ag")).toBe("Kerbwerk AG");
    expect(displayName("schreinerei bärtholzer gmbh")).toBe("Schreinerei Bärtholzer GmbH");
    expect(displayName("wydenmatt schreinerei und holzbau gmbh")).toBe("Wydenmatt Schreinerei und Holzbau GmbH");
    expect(displayName("menuiserie dupont sàrl")).toBe("Menuiserie Dupont Sàrl");
    expect(displayName("menuiserie dupont sarl")).toBe("Menuiserie Dupont Sàrl");
    expect(displayName("acme ltd")).toBe("Acme Ltd");
    expect(displayName("acme inc")).toBe("Acme Inc");
    expect(displayName("acme llc")).toBe("Acme LLC");
    expect(displayName("hl hubelmatter holzhandwerk")).toBe("HL Hubelmatter Holzhandwerk");
    expect(displayName("holz-kumpel")).toBe("Holz-Kumpel");
    // A word with a digit is written as the brand writes it.
    expect(displayName("n8n")).toBe("n8n");
    expect(displayName("make und n8n")).toBe("Make und n8n");
  });

  it("closes brackets and drops one without its pair", () => {
    expect(displayName("Holzkunst Talmatt (Urs Beispiel")).toBe("Holzkunst Talmatt (Urs Beispiel)");
    expect(displayName("Kerbwerk)")).toBe("Kerbwerk");
    expect(displayName("Brunnhalder (Schreinerei) AG")).toBe("Brunnhalder (Schreinerei) AG");
    // The model returned the name with its bracket; cutting the last ")" left "… (Urs Beispiel" on a result page.
    const rules = { hostRules: ownRules("example.ch"), brandTerms: [] };
    expect(cleanProviders([{ name: "Holzkunst Talmatt (Urs Beispiel)" }, { name: "**Kerbwerk)**" }, { name: "(Gaukler" }], { text: "", sources: [] }, rules)).toEqual([
      { name: "Holzkunst Talmatt (Urs Beispiel)" },
      { name: "Kerbwerk" },
      { name: "Gaukler" },
    ]);
  });

  it("keeps names with capitals and web addresses as written, only a small legal form at the end changes", () => {
    expect(displayName("eBay")).toBe("eBay");
    expect(displayName("monday.com")).toBe("monday.com");
    expect(displayName("Schreinerei Bärtholzer gmbh")).toBe("Schreinerei Bärtholzer GmbH");
    expect(displayName("Brättlisberger AG")).toBe("Brättlisberger AG");
    expect(displayName("Skype for Business")).toBe("Skype for Business");
  });

  it("picks the best spelling: with capitals first, then the most used", () => {
    expect(bestSpelling(["kerbwerk ag", "kerbwerk ag"])).toBe("Kerbwerk AG");
    expect(bestSpelling(["brunnhalder", "brunnhalder", "Brunnhalder"])).toBe("Brunnhalder");
    expect(bestSpelling(["ClickUp", "Clickup", "ClickUp"])).toBe("ClickUp");
    expect(bestSpelling(["monday.com", "Monday", "monday.com"])).toBe("monday.com");
  });

  it("cleans the names of one answer the same way", () => {
    const providers = cleanProviders([{ name: "kerbwerk ag", domain: "kerbwerk.ch" }, { name: "eBay" }], { text: "Siehe kerbwerk.ch", sources: [] }, { hostRules: ownRules("example.ch"), brandTerms: [] });
    expect(providers).toEqual([{ name: "Kerbwerk AG", domain: "kerbwerk.ch" }, { name: "eBay" }]);
  });
});
