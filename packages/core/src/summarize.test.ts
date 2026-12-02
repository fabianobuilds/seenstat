import { describe, expect, it } from "vitest";
import { estimateCost, costPerQuestion, effectiveBudget, resolveEngines } from "./cost";
import { MODELS, modelFor, labelsFor, ENGINES } from "./models";
import { editDistance, misspelledDomains, providerNameWords, rate, sameProviderNames, siteShownFor, summarize, withoutTier, withProviderKeys } from "./summarize";
import type { Answer } from "./types";

const answer = (more: Partial<Answer>): Answer => ({
  engine: "chatgpt",
  model: "openai/gpt-6-luna",
  question: "Which tool?",
  run: 1,
  status: "ok",
  text: "",
  mentioned: false,
  cited: false,
  position: null,
  providerDomains: [],
  sources: [],
  costUsd: 0.01,
  durationMs: 1000,
  ...more,
});

describe("summarize", () => {
  it("counts only ok answers, per engine in the canonical order, with Wilson intervals and the median position", () => {
    const answers: Answer[] = [
      answer({ engine: "perplexity", mentioned: true, position: 3, providerDomains: ["beta.com", "gamma.io", "acme.com"] }),
      answer({ engine: "chatgpt", mentioned: true, cited: true, position: 1, providerDomains: ["acme.com", "beta.com"], sources: [{ url: "https://acme.com/", domain: "acme.com" }, { url: "https://g2.com/x", domain: "g2.com" }] }),
      answer({ engine: "chatgpt", mentioned: true, position: 2, providerDomains: ["beta.com", "docs.acme.com"], sources: [{ url: "https://g2.com/y", domain: "g2.com" }, { url: "https://g2.com/z", domain: "g2.com" }] }),
      answer({ engine: "chatgpt", providerDomains: ["beta.com"] }),
      answer({ engine: "chatgpt", status: "error", error: "boom", mentioned: false }),
      answer({ engine: "gemini", status: "skipped" }),
    ];
    const s = summarize(answers, { chatgpt: "ChatGPT (GPT-6 Luna)" });
    expect(s.overall.mentioned).toMatchObject({ hits: 3, total: 4, share: 0.75 });
    expect(s.overall.cited).toMatchObject({ hits: 1, total: 4 });
    expect(s.perEngine.map((e) => [e.engine, e.label, e.mentioned.hits, e.mentioned.total, e.medianPosition])).toEqual([
      ["chatgpt", "ChatGPT (GPT-6 Luna)", 2, 3, 2],
      ["gemini", "Gemini", 0, 0, null],
      ["perplexity", "Perplexity", 1, 1, 3],
    ]);
    expect(s.perEngine[0]?.mentioned.ci95[0]).toBeGreaterThan(0);
    // Own domains (also as subdomain) never appear as competitors; a domain counts once per answer.
    expect(s.competitorMethod).toBe("domains");
    expect(s.competitors).toEqual([
      { key: "beta.com", count: 4, domain: "beta.com" },
      { key: "gamma.io", count: 1, domain: "gamma.io" },
    ]);
    expect(s.sources).toEqual([
      { key: "g2.com", count: 2 },
      { key: "acme.com", count: 1 },
    ]);
  });

  it("groups subdomains under their site in the rankings, once per answer", () => {
    const s = summarize([
      answer({ providerDomains: ["confluence.atlassian.com", "atlassian.com", "learn.microsoft.com"], sources: [{ url: "https://docs.github.com/a", domain: "docs.github.com" }, { url: "https://github.com/b", domain: "github.com" }] }),
      answer({ providerDomains: ["atlassian.com", "shop.example.co.uk"] }),
    ]);
    expect(s.competitors).toEqual([
      { key: "atlassian.com", count: 2, domain: "atlassian.com" },
      { key: "example.co.uk", count: 1, domain: "example.co.uk" },
      { key: "microsoft.com", count: 1, domain: "microsoft.com" },
    ]);
    expect(s.sources).toEqual([{ key: "github.com", count: 1 }]);
  });

  it("counts providers by NAME when every ok answer was read: names and domains merge, once per answer", () => {
    const s = summarize([
      // The old count saw only monday.com here; Asana and ClickUp are named without a web address.
      answer({ providerDomains: ["monday.com"], providers: [{ name: "Asana" }, { name: "monday.com", domain: "monday.com" }, { name: "ClickUp" }] }),
      answer({ engine: "claude", providers: [{ name: "Asana, Inc.", domain: "asana.com" }, { name: "Click Up" }, { name: "Monday" }] }),
      answer({ engine: "gemini", providers: [{ name: "ASANA" }, { name: "Monday.com Work Management", domain: "monday.com" }, { name: "Trello" }] }),
      answer({ engine: "perplexity", providers: [] }),
      answer({ status: "error", providers: undefined }),
    ]);
    expect(s.competitorMethod).toBe("names");
    expect(s.competitors).toEqual([
      { key: "Asana", count: 3, domain: "asana.com" },
      { key: "monday.com", count: 3, domain: "monday.com" },
      { key: "ClickUp", count: 2 },
      { key: "Trello", count: 1 },
    ]);
  });

  it("keeps the grouping of a saved result: a provider with a key counts under that key when summarized again", () => {
    const answers = [
      answer({ providers: [{ name: "Jotform", key: "Jotform" }] }),
      answer({ engine: "claude", providers: [{ name: "Jotform MCP", key: "Jotform" }, { name: "Tally", key: "Tally" }] }),
      answer({ engine: "gemini", providers: [{ name: "Tally" }] }),
    ];
    expect(summarize(answers).competitors).toEqual([
      { key: "Jotform", count: 2 },
      { key: "Tally", count: 2 },
    ]);
    // A key joins names that no spelling rule would join
    const keyed = [answer({ providers: [{ name: "Northwind Forms", key: "Contoso Forms" }] }), answer({ engine: "claude", providers: [{ name: "Contoso Forms" }] })];
    expect(summarize(keyed).competitors).toEqual([{ key: "Contoso Forms", count: 2 }]);
  });

  it("shows each provider in its best spelling: with capitals before all small, legal forms as usual", () => {
    const s = summarize([
      answer({ providers: [{ name: "kerbwerk ag", domain: "kerbwerk.ch" }, { name: "brunnhalder schreinerei" }] }),
      answer({ engine: "claude", providers: [{ name: "kerbwerk ag" }, { name: "Brunnhalder Schreinerei", domain: "brunnhalder-schreinerei.ch" }] }),
      answer({ engine: "gemini", providers: [{ name: "brunnhalder schreinerei" }, { name: "holz-kumpel" }] }),
    ]);
    expect(s.competitors).toEqual([
      // "brunnhalder schreinerei" twice, "Brunnhalder Schreinerei" once: the spelling with capitals wins.
      { key: "Brunnhalder Schreinerei", count: 3, domain: "brunnhalder-schreinerei.ch" },
      // Only ever written in small letters: capitals at the start of each word, the legal form as usual.
      { key: "Kerbwerk AG", count: 2, domain: "kerbwerk.ch" },
      { key: "Holz-Kumpel", count: 1 },
    ]);
  });

  it("puts a plain name into the group of the site that carries it", () => {
    const s = summarize([
      answer({ providers: [{ name: "DATEV Personal", domain: "datev.de" }] }),
      answer({ engine: "claude", providers: [{ name: "DATEV" }, { name: "Sage HR" }] }),
      answer({ engine: "gemini", providers: [{ name: "DATEV" }] }),
    ]);
    expect(s.competitors).toEqual([
      { key: "DATEV", count: 3, domain: "datev.de" },
      { key: "Sage HR", count: 1 },
    ]);
  });

  it("keeps the own domain out of the names and falls back to domains when one ok answer was not read", () => {
    const own = answer({ mentioned: true, position: 1, providerDomains: ["acme.com", "beta.com"], providers: [{ name: "Beta", domain: "beta.com" }, { name: "Acme Docs", domain: "docs.acme.com" }] });
    expect(summarize([own]).competitors).toEqual([{ key: "Beta", count: 1, domain: "beta.com" }]);
    const mixed = summarize([own, answer({ providerDomains: ["gamma.io"] })]);
    expect(mixed.competitorMethod).toBe("domains");
    expect(mixed.competitors.map((c) => c.key)).toEqual(["beta.com", "gamma.io"]);
  });

  it("counts a plan of a product for the product: Asana Enterprise is Asana, Microsoft Teams stays", () => {
    expect(withoutTier("Asana Enterprise")).toBe("Asana");
    expect(withoutTier("monday.com Enterprise plan")).toBe("monday.com");
    expect(withoutTier("Notion (Business)")).toBe("Notion");
    expect(withoutTier("Microsoft Teams")).toBeNull();
    expect(withoutTier("Skype for Business")).toBeNull();
    expect(withoutTier("Enterprise")).toBeNull();
    expect(withoutTier("ClickUp")).toBeNull();
    const s = summarize([
      answer({ providers: [{ name: "ClickUp" }, { name: "Slack" }, { name: "Notion Plus" }] }),
      answer({ engine: "claude", providers: [{ name: "ClickUp Enterprise" }, { name: "Microsoft Teams" }, { name: "Wrike Enterprise", domain: "wrike.com" }] }),
      answer({ engine: "gemini", providers: [{ name: "ClickUp Business" }, { name: "Skype for Business" }] }),
    ]);
    expect(s.competitors).toEqual([
      { key: "ClickUp", count: 3 },
      { key: "Microsoft Teams", count: 1 },
      // No plain "Notion" anywhere and no domain: the plan stays as written.
      { key: "Notion Plus", count: 1 },
      { key: "Skype for Business", count: 1 },
      { key: "Slack", count: 1 },
      // Its own domain shows the product: Wrike.
      { key: "Wrike", count: 1, domain: "wrike.com" },
    ]);
  });

  it("counts a product with AI or KI at the end for the product, by the same rules as the plan words", () => {
    expect(withoutTier("Jotform AI")).toBe("Jotform");
    expect(withoutTier("Formwerk KI")).toBe("Formwerk");
    expect(withoutTier("Zettel AI Pro")).toBe("Zettel");
    expect(withoutTier("AI")).toBeNull();
    expect(withoutTier("Tools for AI")).toBeNull();
    // Without the product named on its own and without its site, "Blickwinkel AI" stays as written.
    const s = summarize([answer({ providers: [{ name: "Blickwinkel AI" }, { name: "Quellbox" }] }), answer({ engine: "claude", providers: [{ name: "Quellbox AI" }] }), answer({ engine: "gemini", providers: [{ name: "Lindenquell AI", domain: "lindenquell.ai" }] })]);
    expect(s.competitors).toEqual([{ key: "Quellbox", count: 2 }, { key: "Blickwinkel AI", count: 1 }, { key: "Lindenquell", count: 1, domain: "lindenquell.ai" }]);
  });

  it("recounts a real typeform.com check: Jotform in 5 answers (before: Jotform 3 and Jotform AI 2, so missing from the list)", () => {
    // Provider names of the 16 answers as read on 2026-12-02 (4 questions x ChatGPT, Claude, Gemini, Perplexity); small companies
    // under invented names, the counts as measured.
    const read: string[][] = [
      ["Tally", "Jotform"], ["Jotform AI", "Fillwerk", "Tally", "Federleicht", "Heuflow", "Google Forms"], ["Jotform AI", "Fillwerk", "Tally AI"], ["Jotform", "Tally", "Fillwerk", "Google Forms + Gemini", "Microsoft Forms + Copilot"],
      ["Fernlicht", "Warumso"], ["Fernlicht", "Lauschlabor", "Konvero", "Strellix", "Klugex", "Remasch", "Marwin Notes", "Kantar Converser", "Ipsos.Digital"], ["Warumso", "Konvero", "Nutzersinn", "Blickwinkel AI", "Qualsio", "Lauschlabor", "Fernlicht"], ["Fernlicht", "Lauschlabor", "Konvero", "Antwortgeber", "Strellix", "Qualtrics", "Quantilo"],
      ["Google Forms", "Microsoft Forms", "Mentimeter"], ["Google Forms", "Microsoft Forms", "Umfrage Überall", "Birnendeck", "Mentimeter", "Kahoot", "Zipplet", "Formativo", "SurveyMonkey", "Zoho Survey", "Jotform", "Flinklehre"], ["Mentimeter", "Zipplet", "Nahkapsel", "Birnendeck", "Google Forms", "Microsoft Forms", "Blickwinkel AI", "Google Classroom", "Leinwand LMS"], ["Google Forms", "Microsoft Forms", "Mentimeter", "Leinwand Quiz", "Slido", "Umfrage Überall", "Qualtrics", "LimeSurvey"],
      ["Qualtrics", "Lauscha"], ["Qualtrics", "Umfragespatz", "Umfragix", "Blockumfrage", "Diaformix", "Sagtensie", "Klugview", "Blickwinkel AI"], ["Sprosse", "Qualtrics", "Alchemio", "Umfragespatz", "Blockumfrage", "Diaformix", "Chatformo"], ["Qualtrics", "Blockumfrage", "Alchemio", "Sprosse"],
    ];
    const engines = ["chatgpt", "claude", "gemini", "perplexity"] as const;
    const s = summarize(read.map((names, i) => answer({ engine: engines[i % 4], providers: names.map((name) => ({ name })) })));
    expect(s.competitors.slice(0, 7)).toEqual([
      // "Google Forms + Gemini" and "Microsoft Forms + Copilot" are spellings of Google Forms and Microsoft Forms (round 7).
      { key: "Google Forms", count: 6 },
      { key: "Qualtrics", count: 6 },
      { key: "Jotform", count: 5 },
      { key: "Microsoft Forms", count: 5 },
      { key: "Fernlicht", count: 4 },
      { key: "Mentimeter", count: 4 },
      { key: "Tally", count: 4 },
    ]);
    expect(s.competitors.some((c) => c.key === "Jotform AI")).toBe(false);
    // "Blickwinkel AI" is never named without AI and has no site here: it stays as written.
    expect(s.competitors.find((c) => c.key === "Blickwinkel AI")?.count).toBe(3);
  });

  it("recounts a real todoist.com check: ClickUp in 5 answers, monday.com in 5 (before: 4 and missing)", () => {
    // Provider names of the 16 answers as read on 2026-12-01 (4 questions x ChatGPT, Claude, Gemini, Perplexity).
    const read: string[][] = [
      [], ["TickTick", "Things 3", "Trello", "Microsoft To Do", "Apple Notes"], ["TickTick", "Things 3"], ["TickTick", "Trello", "Asana", "Notion"],
      ["Asana", "ClickUp", "Trello", "monday.com"], ["Trello", "Asana", "ClickUp", "Monday.com", "Basecamp", "Notion", "Linear", "Jira"], ["Asana", "ClickUp", "Trello", "Basecamp", "Notion"], ["Asana", "Trello", "ClickUp", "monday.com", "Notion", "Basecamp"],
      ["TickTick", "MyStudyLife"], ["My Study Life", "TickTick", "Notion", "Microsoft To Do", "Google Tasks", "Things 3"], ["Notion", "MyStudyLife", "TickTick"], ["TickTick", "MyStudyLife", "Microsoft To Do", "Notion"],
      ["Asana Enterprise", "Microsoft Planner", "Jira"], ["Asana", "monday.com", "Smartsheet", "Wrike", "Microsoft Project/Planner", "Jira", "Planview", "Adobe Workfront", "ServiceNow SPM"], ["Asana Enterprise", "Wrike", "Smartsheet", "ClickUp Enterprise"], ["Smartsheet Enterprise", "Microsoft Planner and Project", "Asana Enterprise", "monday.com Enterprise", "Wrike Enterprise"],
    ];
    const engines = ["chatgpt", "claude", "gemini", "perplexity"] as const;
    const s = summarize(read.map((names, i) => answer({ engine: engines[i % 4], providers: names.map((name) => ({ name })) })));
    expect(s.competitors.slice(0, 7)).toEqual([
      { key: "Asana", count: 9 },
      { key: "Notion", count: 7 },
      { key: "TickTick", count: 7 },
      { key: "Trello", count: 6 },
      { key: "ClickUp", count: 5 },
      { key: "monday.com", count: 5 },
      { key: "MyStudyLife", count: 4 },
    ]);
    expect(s.competitors.find((c) => c.key === "Wrike")?.count).toBe(3);
    expect(s.competitors.find((c) => c.key === "Smartsheet")?.count).toBe(3);
  });

  it("joins the spellings of one company: the words of the shorter name in the longer, a shared word that is not of the trade", () => {
    const words = providerNameWords;
    expect(words("Wydenmatt Schreinerei und Holzbau GmbH")).toEqual(["wydenmatt", "schreinerei", "holzbau"]);
    expect(words("Wydenmatt Schreinerei-Holzbau GmbH")).toEqual(["wydenmatt", "schreinerei", "holzbau"]);
    expect(words("Schreinerei B. Brättlisberger")).toEqual(["schreinerei", "b", "braettlisberger"]);
    expect(words("wydenmatt-holz.ch")).toEqual(["wydenmatt", "holz"]);
    expect(sameProviderNames(words("Wydenmatt Schreinerei"), words("Wydenmatt Schreinerei und Holzbau GmbH"))).toBe(true);
    expect(sameProviderNames(words("Hubelmatter Holzhandwerk"), words("HL Hubelmatter Holzhandwerk GmbH"))).toBe(true);
    // Different companies of one family name, and names that share only words of the trade, stay apart.
    expect(sameProviderNames(words("HubelmatterRäume"), words("HL Hubelmatter Holzhandwerk"))).toBe(false);
    expect(sameProviderNames(words("Hubelmatter Räume"), words("HL Hubelmatter Holzhandwerk"))).toBe(false);
    expect(sameProviderNames(words("Schreinerei B. Brättlisberger"), words("Schreinerei Brättlisberger / Holzmanufaktur"))).toBe(false);
    expect(sameProviderNames(words("Schreinerei Holzbau"), words("Wydenmatt Schreinerei und Holzbau"))).toBe(false);
    expect(sameProviderNames(words("Tannenholzmöbel"), words("Talmatter Tannenholzmöbel"))).toBe(false);
    expect(sameProviderNames(words("Forms"), words("Google Forms"))).toBe(false);
    expect(sameProviderNames(words("Zoho"), words("Zoho Forms"))).toBe(false);
  });

  it("counts the real carpenter check with every spelling joined, and gives each provider of an answer its key in the list", () => {
    // Provider names as read on 2026-12-02 for a carpenter in the Emmental (16 answers), small companies under invented names.
    const read: Array<Array<{ name: string; domain?: string }>> = [
      [{ name: "Schreinerei Einklang / Rüfenwald Handwerk", domain: "ruefenwald-handwerk.ch" }, { name: "Kerbwerk" }],
      [{ name: "Gerzbacher Schreinerei AG" }, { name: "Holzfux Schreiner", domain: "holzfux-schreiner.ch" }, { name: "Hubelmatter Holzhandwerk" }],
      [{ name: "HubelmatterRäume", domain: "hubelmatter-raeume.ch" }, { name: "Schreinerei Brättlisberger / Holzmanufaktur", domain: "braettlisberger.ch" }],
      [{ name: "Brättlisberger AG – Die Holzmanufaktur" }, { name: "HL Hubelmatter Holzhandwerk GmbH", domain: "hubelmatter-holzhandwerk.ch" }, { name: "Wydenmatt Schreinerei und Holzbau GmbH", domain: "wydenmatt-holz.ch" }],
      [{ name: "Schreinerei Einklang / Rüfenwald Handwerk" }, { name: "kerbwerk AG" }],
      [{ name: "Brunnhalder Schreinerei AG" }, { name: "Holzfux" }, { name: "Wydenmatt Schreinerei" }],
      [{ name: "Schreinerei Nafzger AG" }, { name: "Brunnhalder Schreinerei AG" }],
      [{ name: "Schreinerei B. Brättlisberger" }, { name: "Schreinerei Nafzger" }],
      [{ name: "Rüfenwald Handwerk" }],
      [{ name: "Brandiger Holzbau GmbH", domain: "brandiger-holzbau.ch" }, { name: "Holzfux Schreiner" }],
      [{ name: "Brandiger TH Holzbau GmbH" }, { name: "Brunnhalder Schreinerei AG" }],
      [{ name: "Schreinerei Einklang – Rüfenwald Handwerk" }, { name: "Gerzbacher Schreinerei AG" }],
      [{ name: "Schreinerei Einklang / Rüfenwald Handwerk" }, { name: "Kerbwerk AG" }],
      [{ name: "Brandiger Holzbau GmbH" }, { name: "Gerzbacher Schreinerei AG" }, { name: "Holzfux" }],
      [{ name: "Brandiger TH Holzbau GmbH" }, { name: "Wydenmatt Schreinerei und Holzbau GmbH" }, { name: "Schreinerei Brättlisberger / Holzmanufaktur" }],
      [{ name: "Wydenmatt Schreinerei-Holzbau GmbH" }, { name: "Brättlisberger AG, Die Holzmanufaktur" }],
    ];
    const engines = ["chatgpt", "claude", "gemini", "perplexity"] as const;
    const answers = read.map((providers, i) => answer({ engine: engines[i % 4], question: `Q${Math.floor(i / 4) + 1}`, providers }));
    const s = summarize(answers);
    const count = (key: string) => s.competitors.find((c) => c.key === key)?.count;
    // Before round 7 the Wydenmatt spellings counted 2, 1 and 1 apart and were missing from the list; now 4.
    expect(count("Wydenmatt Schreinerei und Holzbau GmbH")).toBe(4);
    expect(count("Brättlisberger AG – Die Holzmanufaktur") ?? count("Schreinerei Brättlisberger / Holzmanufaktur")).toBe(4);
    expect(count("Schreinerei Einklang / Rüfenwald Handwerk")).toBe(5);
    expect(count("Brandiger Holzbau GmbH")).toBe(4);
    expect(count("Hubelmatter Holzhandwerk") ?? count("HL Hubelmatter Holzhandwerk GmbH")).toBe(2);
    // Another company of the same family name, and another Brättlisberger, stay apart.
    expect(count("HubelmatterRäume")).toBe(1);
    expect(count("Schreinerei B. Brättlisberger")).toBe(1);
    // Every provider of an answer carries the key it is counted under: a count per question agrees with the list.
    const keyed = withProviderKeys(answers);
    expect(keyed[15]?.providers?.map((p) => p.key)).toEqual(["Wydenmatt Schreinerei und Holzbau GmbH", keyed[3]?.providers?.[0]?.key]);
    expect(keyed[5]?.providers?.[2]).toEqual({ name: "Wydenmatt Schreinerei", key: "Wydenmatt Schreinerei und Holzbau GmbH" });
    const keys = new Set(s.competitors.map((c) => c.key));
    for (const a of keyed) for (const p of a.providers ?? []) expect(keys.has(p.key ?? "")).toBe(true);
    const perQuestion = (key: string) => ["Q1", "Q2", "Q3", "Q4"].map((q) => keyed.filter((a) => a.question === q && a.providers?.some((p) => p.key === key)).length);
    expect(perQuestion("Wydenmatt Schreinerei und Holzbau GmbH")).toEqual([1, 1, 0, 2]);
  });

  it("never joins spellings of two websites, nor a short name that fits two companies", () => {
    const s = summarize([
      answer({ providers: [{ name: "Wydenmatt Holz", domain: "wydenmatt-holz.ch" }] }),
      answer({ engine: "claude", providers: [{ name: "Wydenmatt", domain: "wydenmatt.de" }] }),
      answer({ engine: "gemini", providers: [{ name: "HL Hubelmatter Holzhandwerk" }, { name: "Hubelmatter Räume" }] }),
      answer({ engine: "perplexity", providers: [{ name: "Hubelmatter" }] }),
    ]);
    expect(s.competitors).toEqual([
      { key: "HL Hubelmatter Holzhandwerk", count: 1 },
      { key: "Hubelmatter", count: 1 },
      { key: "Hubelmatter Räume", count: 1 },
      { key: "Wydenmatt", count: 1, domain: "wydenmatt.de" },
      { key: "Wydenmatt Holz", count: 1, domain: "wydenmatt-holz.ch" },
    ]);
    // Counted by web address, a provider's key is its site; the own site gets none.
    const own = answer({ mentioned: true, position: 1, providerDomains: ["acme.com", "beta.com"], providers: [{ name: "acme.com", domain: "acme.com" }, { name: "beta.com", domain: "beta.com" }] });
    const keyed = withProviderKeys([own, answer({ providerDomains: ["gamma.io"] })]);
    expect(keyed[0]?.providers).toEqual([{ name: "acme.com", domain: "acme.com" }, { name: "beta.com", domain: "beta.com", key: "beta.com" }]);
    expect(keyed[1]?.providers).toBeUndefined();
  });

  describe("never two companies as one (round 8)", () => {
    // The real case of a carpenter check on 2026-12-02, with invented names: a "Schreinerei Brättlisberger GmbH" in Wasen
    // (brettcam.ch) and a "Brättlisberger AG, Die Holzmanufaktur" (braettlisberger.ch), with its kitchens TALKÜCHE (talkueche.ch).
    // ChatGPT names the GmbH with a link and the name step gave it no website; Gemini calls the AG "Schreinerei Brättlisberger"
    // too. Shown were the name of the one and the website of the other, in 7 answers.
    const source = (domain: string, title: string) => ({ url: `https://www.${domain}/`, domain, title });
    const read = (key?: (name: string) => string): Answer[] => {
      const p = (name: string, domain?: string) => ({ name, ...(domain ? { domain } : {}), ...(key ? { key: key(name) } : {}) });
      return [
        answer({ engine: "claude", question: "Q1", providers: [p("Brättlisberger, Die Holzmanufaktur", "braettlisberger.ch")], sources: [source("braettlisberger.ch", "Holzmanufaktur")] }),
        answer({ engine: "gemini", question: "Q1", providers: [p("Holzmanufaktur Brättlisberger", "braettlisberger.ch")] }),
        answer({ engine: "perplexity", question: "Q1", providers: [p("Brättlisberger AG", "braettlisberger.ch")], sources: [source("braettlisberger.ch", "Brättlisberger AG: Holzmanufaktur")] }),
        answer({
          engine: "chatgpt",
          question: "Q2",
          text: "- **Schreinerei Gaukler, Langnau**: Möbel und Küchen. ([gaukler-holz.ch](https://www.gaukler-holz.ch/))\n- **Schreinerei Brättlisberger, Wasen im Emmental**: Möbel nach Mass, mit Holz aus der Region. ([brettcam.ch](https://www.brettcam.ch/?utm_source=openai))",
          providers: [p("Schreinerei Gaukler", "gaukler-holz.ch"), p("Schreinerei Brättlisberger")],
          sources: [source("gaukler-holz.ch", "Schreinerei Gaukler"), source("brettcam.ch", "bei der Schreinerei Brättlisberger - brettcams Webseite!")],
        }),
        answer({ engine: "claude", question: "Q2", providers: [p("Brättlisberger Holzmanufaktur")] }),
        answer({ engine: "gemini", question: "Q3", providers: [p("Schreinerei Brättlisberger", "braettlisberger.ch")] }),
        answer({
          engine: "perplexity",
          question: "Q3",
          providers: [p("Brättlisberger/TALKÜCHE", "talkueche.ch")],
          sources: [source("talkueche.ch", "Schweizer Küchen nach Mass | TALKÜCHE® von Brättlisberger AG")],
        }),
      ];
    };
    const expected = [
      { key: "Brättlisberger, Die Holzmanufaktur", count: 6, domain: "braettlisberger.ch" },
      { key: "Schreinerei Brättlisberger", count: 1, domain: "brettcam.ch" },
      { key: "Schreinerei Gaukler", count: 1, domain: "gaukler-holz.ch" },
    ];

    it("keeps a company apart that its answer shows on another website, and puts the kitchens whose page names their owner to it", () => {
      expect(summarize(read()).competitors).toEqual(expected);
      // The website the answer shows: its line names the company and links the site, and a source there carries the name.
      const gmbh = read()[3] as Answer;
      expect(siteShownFor("Schreinerei Brättlisberger", gmbh)).toBe("brettcam.ch");
      // Not when the line names another provider of the answer too, or no source on the site carries the name.
      expect(siteShownFor("Schreinerei Brättlisberger", { ...gmbh, text: "Schreinerei Gaukler und Schreinerei Brättlisberger ([brettcam.ch](https://www.brettcam.ch/))" })).toBeNull();
      expect(siteShownFor("Schreinerei Brättlisberger", { ...gmbh, sources: [source("brettcam.ch", "Willkommen")] })).toBeNull();
      // Never a directory, and never the website of another provider whose name shares no word with this one.
      expect(siteShownFor("Schreinerei Brättlisberger", { ...gmbh, text: "Schreinerei Brättlisberger ([local.ch](https://www.local.ch/x))", sources: [source("local.ch", "Schreinerei Brättlisberger in Wasen")] })).toBeNull();
      expect(siteShownFor("Schreinerei Brättlisberger", gmbh, { knownSites: new Map([["brettcam.ch", [["gaukler"]]]]) })).toBeNull();
    });

    it("never joins them by the key of a saved result that put both together, and shows that name for neither", () => {
      const saved = read((name) => (name === "Brättlisberger/TALKÜCHE" ? name : name === "Schreinerei Gaukler" ? name : "Schreinerei Brättlisberger"));
      expect(summarize(saved).competitors).toEqual(expected);
      // A saved key of one company still keeps its grouping.
      const keyed = withProviderKeys(read());
      expect(summarize(keyed).competitors).toEqual(expected);
      expect(keyed[3]?.providers?.map((x) => x.key)).toEqual(["Schreinerei Gaukler", "Schreinerei Brättlisberger"]);
      expect(keyed[6]?.providers?.[0]?.key).toBe("Brättlisberger, Die Holzmanufaktur");
    });

    it("leaves a name without a website that fits both companies on its own, and the kitchens apart without their owner's name", () => {
      const more = [...read(), answer({ engine: "chatgpt", question: "Q4", providers: [{ name: "Schreinerei Brättlisberger" }] })];
      expect(summarize(more).competitors).toEqual([expected[0], expected[1], { key: "Schreinerei Brättlisberger", count: 1 }, expected[2]]);
      const unsure = read().map((a) => ({ ...a, sources: a.sources.map((x) => (x.domain === "talkueche.ch" ? { ...x, title: "Schweizer Küchen nach Mass | TALKÜCHE" } : x)) }));
      expect(summarize(unsure).competitors).toEqual([{ ...expected[0], count: 5 }, { key: "Brättlisberger/TALKÜCHE", count: 1, domain: "talkueche.ch" }, expected[1], expected[2]]);
    });

    it("counts one company on its websites in two countries as one", () => {
      const s = summarize([
        answer({ providers: [{ name: "Formwerk", domain: "formwerk.com" }] }),
        answer({ engine: "claude", providers: [{ name: "Formwerk", domain: "formwerk.de" }] }),
        answer({ engine: "gemini", providers: [{ name: "Formwerk" }] }),
      ]);
      expect(s.competitors).toEqual([{ key: "Formwerk", count: 3, domain: "formwerk.com" }]);
    });
  });

  it("lists the own domain written wrongly, but never the own domain, a real source or a recommended provider", () => {
    const answers = [
      answer({ engine: "gemini", text: "Ask talmatter-tannenholzmoebels.ch or www.talmatter-tannenholzmoebel.ch, also talmatter-tannenholzmoebel.de." }),
      answer({ engine: "claude", text: "Visit talmatter-tannenholzmoebels.ch and talmatter-tannenholzmobel.ch and emmental-moebel.ch." }),
      answer({ engine: "perplexity", text: "See talmatter-tannenholzmobel.ch.", sources: [{ url: "https://talmatter-tannenholzmobel.ch/", domain: "talmatter-tannenholzmobel.ch" }] }),
      answer({ engine: "chatgpt", text: "Try talmatter-tannenholzmoebl.ch.", providers: [{ name: "Moebl", domain: "talmatter-tannenholzmoebl.ch" }] }),
      answer({ engine: "chatgpt", status: "error", text: "talmatter-tannenholzmoebels.ch" }),
    ];
    expect(misspelledDomains(answers, "talmatter-tannenholzmoebel.ch")).toEqual([{ written: "talmatter-tannenholzmoebels.ch", count: 2, engines: ["claude", "gemini"] }]);
    expect(summarize(answers, {}, { domain: "talmatter-tannenholzmoebel.ch" }).misspelledDomains).toEqual([{ written: "talmatter-tannenholzmoebels.ch", count: 2, engines: ["claude", "gemini"] }]);
    // Without the domain, or for a short name, nothing is listed.
    expect(summarize(answers).misspelledDomains).toBeUndefined();
    expect(misspelledDomains([answer({ text: "Try acne.com" })], "acme.com")).toEqual([]);
    expect(editDistance("todoist", "todoits")).toBe(1);
    expect(editDistance("todoist", "todo")).toBe(3);
  });

  it("an empty check is all zeros, not NaN", () => {
    expect(summarize([])).toEqual({ overall: { mentioned: rate(0, 0), cited: rate(0, 0) }, perEngine: [], competitors: [], sources: [], competitorMethod: "domains" });
    expect(rate(0, 0)).toEqual({ hits: 0, total: 0, share: 0, ci95: [0, 0] });
  });
});

describe("cost and models", () => {
  it("has one model per engine and tier, Perplexity searches by itself, everything else gets the plugin", () => {
    for (const engine of ENGINES) for (const tier of ["cheap", "deep"] as const) expect(modelFor(engine, tier).engine).toBe(engine);
    expect(MODELS).toHaveLength(8);
    for (const m of MODELS) {
      expect(m.model).toMatch(/^[a-z0-9-]+\/[a-z0-9.-]+$/);
      expect(m.search).toBe(m.engine === "perplexity" ? "builtin" : "plugin");
      expect(m.estimatedCostUsd).toBeGreaterThan(0);
    }
    expect(labelsFor("deep").claude).toBe("Claude (Opus 5.5)");
  });

  it("estimates questions x runs x the estimate per answer", () => {
    expect(costPerQuestion(ENGINES, "cheap")).toBe(0.188);
    // Plus reading the provider names afterwards: 0.0005 per answer.
    expect(estimateCost({ questionCount: 4 })).toBe(0.76);
    expect(estimateCost({ questionCount: 2, runs: 3, engines: ["perplexity"], tier: "deep" })).toBe(0.153);
    expect(estimateCost({ questionCount: 0 })).toBe(0);
    expect(() => estimateCost({ questionCount: 1, runs: 0 })).toThrow(RangeError);
  });

  it("caps budgets at 5 USD and keeps engines in the canonical order", () => {
    expect(effectiveBudget(0.5)).toBe(0.5);
    expect(effectiveBudget(20)).toBe(5);
    expect(() => effectiveBudget(-1)).toThrow(RangeError);
    expect(() => effectiveBudget(Number.NaN)).toThrow(RangeError);
    expect(resolveEngines(["perplexity", "chatgpt", "chatgpt"])).toEqual(["chatgpt", "perplexity"]);
    expect(resolveEngines(undefined)).toEqual(["chatgpt", "claude", "gemini", "perplexity"]);
  });
});
