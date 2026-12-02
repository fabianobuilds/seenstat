import { describe, expect, it } from "vitest";
import type { CheckResult } from "@seenstat/core";
import { nextCheckFrom } from "@/lib/limits";
import { compactResult } from "@/lib/stored";
import { enginesAlike, ownUseSentence, toCheckView, toResultView, type CheckRow } from "@/lib/view";
import { rate } from "@/lib/stats";
import { sampleResult } from "./helpers";

/** A result as a newer core would give it: competitors by name, providers per answer. */
function withNames(result: CheckResult): CheckResult {
  const summary = {
    ...result.summary,
    competitorMethod: "names",
    competitors: [
      { key: "Example", count: 9, domain: "example.com" },
      { key: "Rival Works", count: 6, domain: "rival.example" },
      { key: "Other Co", count: 2 },
    ],
  };
  const answers = result.answers.map((a) => ({ ...a, providers: [{ name: "Rival Works", domain: "rival.example" }, { name: "Other Co" }] }));
  return { ...result, summary, answers } as unknown as CheckResult;
}

describe("result view", () => {
  it("works with a result of the current core: competitors by web address, no providers", () => {
    const view = toResultView("example.com", sampleResult("example.com", { mentionedEvery: 4 }));
    expect(view.competitorMethod).toBe("domains");
    expect(view.competitorsTitle).toBe("Websites also named");
    expect(view.competitors[0]).toEqual({ key: "rival.example", count: 16, domain: null });
    expect(view.rank).toBe(
      "3rd place among the websites named, counted over all 16 answers: you were named in 4. Ahead of you: rival.example (16 answers) and other.example (12 answers).",
    );
    expect(view.origin).toBe("4 questions, each asked to 4 AIs");
    expect(view.overallRange).toEqual({ low: 2, high: 8 });
    expect(view.engines.map((e) => e.range)).toEqual([
      { low: 2, high: 4 },
      { low: 0, high: 2 },
      { low: 0, high: 2 },
      { low: 0, high: 2 },
    ]);
    expect(view.answers.flatMap((q) => q.answers).every((a) => a.providers.length === 0)).toBe(true);
    expect(view.verdict).toEqual({ level: "sometimes", label: "Sometimes named" });
    expect(view.answersPerEngine).toBe(4);
  });

  it("works with a newer core: competitors by name with their web address, the own brand left out", () => {
    const view = toResultView("example.com", withNames(sampleResult("example.com", { mentionedEvery: 4 })));
    expect(view.competitorMethod).toBe("names");
    expect(view.competitorsTitle).toBe("Also recommended");
    expect(view.competitors).toEqual([
      { key: "Rival Works", count: 6, domain: "rival.example" },
      { key: "Other Co", count: 2, domain: null },
    ]);
    expect(view.rank).toBe("2nd place among the companies named, counted over all 16 answers: you were named in 4. Ahead of you: Rival Works (6 answers).");
    expect(view.answers[0]!.answers[0]!.providers).toEqual(["Rival Works", "Other Co"]);
  });

  it("groups the answers by question, counts per question, and keeps failed answers without text", () => {
    const result = sampleResult("example.com", { mentionedEvery: 2 });
    result.answers[1] = { ...result.answers[1]!, status: "error", text: undefined, error: "upstream 500" };
    result.answers[2] = {
      ...result.answers[2]!,
      sources: [
        { url: "javascript:alert(1)", domain: "evil.example" },
        { url: "https://ok.example/a", domain: "ok.example", title: "OK" },
      ],
    };
    const view = toResultView("example.com", result);
    const first = view.answers[0]!;
    expect(first.question).toBe("q1");
    expect(first.counted).toBe(3);
    expect(first.named).toBe(2);
    expect(first.answers[1]).toMatchObject({ engine: "claude", status: "error", text: null, mentioned: false });
    expect(first.answers[2]!.sources).toEqual([
      // No number from the core: no number on the page, never the place in the list
      { url: "https://ok.example/a", domain: "ok.example", site: "ok.example", label: "OK", titled: true, refs: [] },
    ]);
    expect(JSON.stringify(view)).not.toContain("upstream 500");
  });

  it("names the market, and says in which language the questions were asked when it is not English", () => {
    const english = toResultView("example.com", sampleResult("example.com"));
    expect(english.countryName).toBe("Switzerland");
    expect(english.languageNote).toBeNull();
    const german = sampleResult("example.ch");
    german.input = { ...german.input, country: "CH", language: "de" };
    expect(toResultView("example.ch", german).languageNote).toBe("Questions in German.");
  });

  it("names the models of the free check instead of calling them cheap", () => {
    const view = toResultView("example.com", sampleResult("example.com"));
    expect(view.modelsText).toBe("ChatGPT (GPT-6 Luna), Claude (Sonnet 5.5), Gemini (3.5 Flash-Lite) and Perplexity (Sonar Pro Search)");
  });

  it("keeps the own website out of the lists of competitors and sources", () => {
    const result = sampleResult("example.com");
    result.summary.competitors = [{ key: "blog.example.com", count: 3 }, { key: "rival.example", count: 2 }];
    result.answers[0] = {
      ...result.answers[0]!,
      sources: [
        { url: "https://blog.example.com/a", domain: "blog.example.com" },
        { url: "https://reviews.example/a", domain: "reviews.example" },
      ],
    };
    const view = toResultView("example.com", result);
    expect(view.competitors.map((c) => c.key)).toEqual(["rival.example"]);
    expect([...view.directories, ...view.companies].map((s) => s.key)).toEqual(["reviews.example"]);
    expect(view.ownUsed).toEqual({ hits: 1, total: 16 });
  });

  it("works on a stored, compacted result the same way", () => {
    const result = withNames(sampleResult("example.com", { mentionedEvery: 3 }));
    expect(toResultView("example.com", compactResult(result))).toEqual(toResultView("example.com", result));
  });
});

describe("result view: lists and sources", () => {
  it("does not cut a tie silently: names the further entries with the same count", () => {
    const result = sampleResult("example.com", { mentionedEvery: 4 });
    result.summary.competitors = ["A", "B", "C", "D", "E", "F", "G", "H"].map((key, i) => ({ key, count: i < 4 ? 9 - i : 3 }));
    const view = toResultView("example.com", result);
    expect(view.competitors.map((c) => c.key)).toEqual(["A", "B", "C", "D", "E"]);
    expect(view.competitorsMore).toEqual({ count: 3, keys: ["F", "G", "H"], others: 0 });
    result.summary.competitors = ["A", "B", "C", "D", "E", "F"].map((key, i) => ({ key, count: 9 - i }));
    expect(toResultView("example.com", result).competitorsMore).toBeNull();
  });

  it("lists each page an AI read once, with its title or else its address, the numbers the text uses, no tracking parts", () => {
    const result = sampleResult("example.com");
    result.answers[0] = {
      ...result.answers[0]!,
      sources: [
        { url: "https://emmental-moebel.example/", domain: "emmental-moebel.example", title: "emmental-moebel.example" },
        { url: "https://www.emmental-moebel.example", domain: "emmental-moebel.example", title: null },
        { url: "https://reviews.example/best?utm_source=openai", domain: "reviews.example", title: "Best rated", index: 5 },
        { url: "https://reviews.example/best", domain: "reviews.example", title: "Best rated", index: 7 },
      ],
    };
    // Stored from round 5 on: the numbers come from the core only
    const sources = toResultView("example.com", { ...result, sourceNumbers: "index" } as CheckResult).answers[0]!.answers[0]!.sources;
    expect(sources).toEqual([
      {
        url: "https://emmental-moebel.example/",
        domain: "emmental-moebel.example",
        site: "emmental-moebel.example",
        label: "emmental-moebel.example",
        titled: false,
        refs: [],
      },
      {
        url: "https://reviews.example/best",
        domain: "reviews.example",
        site: "reviews.example",
        label: "Best rated",
        titled: true,
        refs: [5, 7],
      },
    ]);
  });

  it("stores every source with its number up to a guard of 60, without exact doubles", () => {
    const result = sampleResult("example.com");
    result.answers[0] = {
      ...result.answers[0]!,
      sources: [
        ...Array.from({ length: 65 }, (_, i) => ({ url: `https://s${i}.example/`, domain: `s${i}.example`, title: `T${i}` })),
      ],
    };
    result.answers[1] = {
      ...result.answers[1]!,
      sources: [
        { url: "https://a.example/", domain: "a.example", index: 3 },
        { url: "https://a.example/", domain: "a.example", index: 3 },
        { url: "javascript:alert(1)", domain: "x" },
        { url: "https://b.example/", domain: "b.example" },
      ],
    };
    const stored = compactResult(result);
    expect(stored.answers[0]!.sources).toHaveLength(60);
    expect(stored.answers[0]!.sources[59]).toEqual({ url: "https://s59.example/", domain: "s59.example", title: "T59" });
    expect(stored.answers[1]!.sources).toEqual([
      { url: "https://a.example/", domain: "a.example", title: null, index: 3 },
      { url: "https://b.example/", domain: "b.example", title: null },
    ]);
  });

  it("passes city, homepage title and wrongly written addresses on to the next steps", () => {
    const result = sampleResult("example.com", { mentionedEvery: 4 }) as CheckResult & { questionsStep?: unknown };
    result.questionsStep = { city: "Bern", site: { title: "Home | My Site", defaultTitle: true } };
    (result.summary as unknown as { misspelledDomains: unknown }).misspelledDomains = [
      { written: "exa-mple.com", count: 2, engines: ["gemini"] },
      { written: "<script>", count: 1, engines: [] },
    ];
    const steps = toResultView("example.com", result).nextSteps;
    const text = steps.map((s) => s.detail).join(" ");
    expect(text).toContain('Your homepage title is "Home | My Site"');
    expect(text).toContain("exa-mple.com");
    expect(text).not.toContain("<script>");
  });
});

describe("dates of a check", () => {
  it("a new check of the same website is possible 30 days after the check", () => {
    expect(nextCheckFrom("2026-12-01T12:00:00.000Z").toISOString()).toBe("2026-12-31T12:00:00.000Z");
    const row: CheckRow = {
      id: "abc",
      domain: "example.com",
      status: "done",
      input: { fake: false },
      result: sampleResult("example.com"),
      progress: null,
      error: null,
      created_at: new Date("2026-12-01T12:00:00Z"),
      finished_at: new Date("2026-12-01T12:00:40Z"),
    };
    const view = toCheckView(row);
    expect(view.createdAt).toBe("2026-12-01T12:00:00.000Z");
    expect(view.nextCheckFrom).toBe("2026-12-31T12:00:00.000Z");
  });
});

describe("result view: by question, by AI, own website", () => {
  it("gives each question its kind, its count and the AIs that named you; the verdict counts the general questions", () => {
    // Named in every answer to q4 only (mentionedEvery 1 would be all): mark q4 answers by hand
    const result = sampleResult("example.com") as CheckResult & { questionsStep?: unknown };
    result.answers = result.answers.map((a) => (a.question === "q4" && a.engine !== "gemini" ? { ...a, mentioned: true } : a));
    result.summary.overall.mentioned = rate(3, 16);
    result.questionsStep = { city: null, site: null, kinds: ["general", "general", "general", "specialty"] };
    const view = toResultView("example.com", result);
    expect(view.answers.map((q) => [q.kind, q.named, q.counted])).toEqual([
      ["general", 0, 4],
      ["general", 0, 4],
      ["general", 0, 4],
      ["specialty", 3, 4],
    ]);
    expect(view.answers[3]!.namedBy).toEqual(["ChatGPT", "Claude", "Perplexity"]);
    expect(view.verdict.label).toBe("Not named for general questions");
    expect(view.kindsLine).toBe("General questions: named in 0 of 12 answers. Your specialty: 3 of 4.");
    expect(view.kinds).toEqual({ general: { named: 0, counted: 12 }, specialty: { named: 3, counted: 4 } });
    expect(view.shareText).toBe(
      "Not named for general questions: ChatGPT, Claude, Gemini and Perplexity named example.com in 0 of 12 answers to general questions and in 3 of 4 for its specialty.",
    );
    expect(view.shareLines).toEqual({ headline: "Not named for general questions", detail: "0 of 12 general answers, 3 of 4 for its specialty" });
    expect(view.verdictLegend).toMatch(/^The levels count the answers to the general questions/);
    // What the general questions are, before any number, with one of them; and where the level stands (round 8)
    expect(view.verdictIntro).toMatch(/^This rating counts only the general questions: the ones most customers ask first, like "/);
    expect(view.verdictIntro).toContain('"Not named" is the lowest of four levels (Not named, Rarely, Sometimes, Often): none of these answers named you.');
    // General questions and all questions apart, each with its own count
    expect(view.generalLine).toBe("Named in 0 of 12 answers (3 questions, each asked to 4 AIs).");
    // Without a name in the question ("q4"), the specialty is said as "questions about your specialty", with how it reads alone
    expect(view.allLine).toBe(
      'Named in 3 of 16 answers (4 questions, each asked to 4 AIs). Questions about your specialty: named in 3 of 4 answers. On its own that would read "Often named".',
    );
    expect(view.rangeLine).toBe(
      "Asked again, the same questions would likely give 0 to 3 of 12. With so few answers, the next check could come out up to two levels higher.",
    );
    // Kinds that do not fit the questions count as unknown
    result.questionsStep = { city: null, site: null, kinds: ["general", "specialty"] };
    const unknown = toResultView("example.com", result);
    expect(unknown.answers.every((q) => q.kind === null)).toBe(true);
    expect(unknown.verdictBasis).toBe("all");
    expect(unknown.focusLine).toBe('All 3 times you were named, it was for one question: "q4". For the other 3 questions, no AI named you.');
  });

  it("says the AIs gave about the same result only when every two ranges overlap", () => {
    const row = (hits: number) => ({ mentioned: rate(hits, 4) });
    expect(enginesAlike([row(1), row(1), row(1), row(1)])).toBe(true);
    expect(enginesAlike([row(1), row(3), row(2), row(1)])).toBe(true);
    expect(enginesAlike([row(0), row(4), row(2), row(2)])).toBe(false);
    expect(enginesAlike([row(2)])).toBe(false);
  });

  it("says whether the answers that named you had used your website, from the listed pages", () => {
    expect(ownUseSentence(4, 4)).toBe("Every answer that named you had used your website.");
    expect(ownUseSentence(4, 3)).toBe("In 3 of 4 answers that named you, the AI had used your website.");
    expect(ownUseSentence(4, 0)).toBe("None of the answers that named you had used your website.");
    expect(ownUseSentence(1, 1)).toBe("The answer that named you had used your website.");
    expect(ownUseSentence(0, 0)).toBeNull();
    const result = sampleResult("example.com", { mentionedEvery: 4 });
    result.answers[0] = { ...result.answers[0]!, sources: [{ url: "https://www.example.com/about", domain: "example.com" }] };
    const view = toResultView("example.com", result);
    expect(view.answers[0]!.answers[0]!.cited).toBe(true);
    expect(view.ownUsed).toEqual({ hits: 1, total: 16 });
    expect(view.ownUse).toBe("In 1 of 4 answers that named you, the AI had used your website.");
  });
});
