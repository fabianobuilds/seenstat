// The two real free checks of 1 December 2026 behind Kundenblick round 3: typeform.com (stored as the example of the home page)
// and a carpentry shop in the Emmental (shortened fixture). The page must read them honestly and give tips from their data.
import { describe, expect, it } from "vitest";
import type { CheckResult } from "@seenstat/core";
import { toResultView } from "@/lib/view";
import schreinereiJson from "./fixtures/schreinerei-result.json";
// Frozen copy of the typeform.com check of 1 December 2026 (the example until 2 December), so these tests do not move
// when the example of the home page is measured again.
import typeformJson from "./fixtures/typeform-result.json";

const TYPEFORM = typeformJson as unknown as CheckResult;

const SCHREINEREI = schreinereiJson as unknown as CheckResult & { questionsStep: { kinds: unknown } };
const withoutKinds = (): CheckResult => ({ ...SCHREINEREI, questionsStep: { ...SCHREINEREI.questionsStep, kinds: null } }) as CheckResult;
const allText = (view: ReturnType<typeof toResultView>) =>
  view.nextSteps.map((s) => `${s.title} ${s.detail} ${(s.links ?? []).map((l) => `${l.label} ${l.url}`).join(" ")}`).join(" ");

describe("real result: typeform.com, 15 of 16", () => {
  const view = toResultView("typeform.com", TYPEFORM);

  it("is strong: no G2 tip, no google.com, no page with prices; who keeps up and where the own website was not used", () => {
    expect(view.verdict.label).toBe("Often named");
    const text = allText(view);
    expect(text).not.toMatch(/g2\.com|google\.com|Get listed|Add a page|Add pages|prices/i);
    // Round 7: first where the others came before it, then where Jotform keeps up, then the own website
    expect(view.nextSteps.map((s) => s.id)).toEqual(["ahead", "catch-up", "cite"]);
    const catchUp = view.nextSteps[1]!;
    expect(catchUp.title).toBe("See where Jotform was named as often as you");
    expect(catchUp.detail).toContain("Jotform was named in 9 of 16 answers, the most after you.");
    expect(catchUp.detail).toContain("it was named as often as you: 4 of 4 answers, you 4 of 4.");
    expect(catchUp.links![0]).toEqual({ lead: "Its website", label: "jotform.com", url: "https://jotform.com/" });
    expect(catchUp.links![1]!.url).toMatch(/^https:\/\/www\.jotform\.com\//);
    expect(view.nextSteps[2]!.detail).toContain("You were named in 15 answers, but only 4 of these answers had used your own website.");
    expect(view.nextSteps[2]!.detail).toContain("Claude and Gemini named you 4 times each and never used your website.");
    // No guess about JavaScript: the check read the homepage itself
    expect(view.nextSteps[2]!.developer).toBeUndefined();
  });

  it("counts the websites from the pages listed under the answers: google.com 2, as the page shows it", () => {
    const all = [...view.directories, ...view.companies];
    const count = (key: string) => all.find((s) => s.key === key)?.count;
    // Before: 3 from the core, while only 2 answers listed a Google page
    expect(count("google.com")).toBe(2);
    const listed = view.answers.flatMap((q) => q.answers).filter((a) => a.status === "ok" && a.sources.some((s) => s.site === "google.com"));
    expect(listed).toHaveLength(2);
    expect(count("jotform.com")).toBe(5);
    // Every count equals the answers that list a page of that website
    for (const site of all) {
      const n = view.answers.flatMap((q) => q.answers).filter((a) => a.status === "ok" && a.sources.some((s) => s.site === site.key)).length;
      expect(site.count, site.key).toBe(n);
    }
    // Directories and review sites apart from the websites of other companies; microsoft.com is the site of Microsoft Forms
    expect(view.directories.map((s) => s.key)).toContain("g2.com");
    expect(view.companies.map((s) => s.key)).not.toContain("g2.com");
    expect(view.directories.map((s) => s.key)).not.toContain("jotform.com");
    expect(view.ownUsed).toEqual({ hits: 4, total: 16 });
    expect(view.ownUse).toBe("In 4 of 15 answers that named you, the AI had used your website.");
  });

  it("rank and range in honest words; by question with the AIs; the AIs about the same", () => {
    expect(view.rank).toBe("1st place among the companies named, counted over all 16 answers: you were named in 15. Next: Jotform (9 answers).");
    expect(view.rangeLine).toBe('Asked again, the same questions would likely give 11 to 16 of 16. That would still read "Often named".');
    // Perplexity 3 of 4, the others 4 of 4: never "the same", the one that differs named
    expect(view.enginesNote).toBe(
      "Perplexity named you in 3 of 4 answers, the other three AIs in all 4. With 4 answers each, this difference could be chance. The thin line under each bar shows the likely range for these questions if they were asked again.",
    );
    // No kinds: one count for all answers, no line for the general questions
    expect(view.generalLine).toBeNull();
    expect(view.allLine).toBe("Named in 15 of 16 answers (4 questions, each asked to 4 AIs).");
    expect(view.enginesAlike).toBe(true);
    expect(view.answers.map((q) => `${q.named} of ${q.counted}`)).toEqual(["4 of 4", "4 of 4", "4 of 4", "3 of 4"]);
    expect(view.answers[3]!.namedBy).toEqual(["ChatGPT", "Claude", "Gemini"]);
    // No kinds in this older result: the verdict counts every answer
    expect(view.verdictBasis).toBe("all");
    expect(view.kindsLine).toBeNull();
  });
});

describe("real result: carpentry shop in the Emmental, 4 of 16 from one question", () => {
  const view = toResultView(SCHREINEREI.input.domain, SCHREINEREI);

  it("the verdict comes from the general questions: not named for them, with both numbers", () => {
    expect(view.verdict.label).toBe("Not named for general questions");
    expect(view.verdictLegend).toContain("Not named = in none of those answers.");
    expect(view.shareText).toBe(
      "Not named for general questions: ChatGPT, Claude, Gemini and Perplexity named talmatter-tannenholzmoebel.ch in 0 of 12 answers to general questions and in 4 of 4 for its specialty.",
    );
    expect(view.verdictBasis).toBe("general");
    expect(view.kindsLine).toBe("General questions: named in 0 of 12 answers. Your specialty: 4 of 4.");
    expect(view.focusLine).toBeNull();
    expect(view.answers.map((q) => q.kind)).toEqual(["general", "general", "general", "specialty"]);
    expect(view.answers[3]!.namedBy).toEqual(["ChatGPT", "Claude", "Gemini", "Perplexity"]);
  });

  it("without kinds: the level as before, and the line that all 4 came from one question", () => {
    const old = toResultView(SCHREINEREI.input.domain, withoutKinds());
    expect(old.verdict.label).toBe("Sometimes named");
    expect(old.kindsLine).toBeNull();
    expect(old.focusLine).toBe(
      'All 4 times you were named, it was for one question: "Welchen Schreiner im Emmental empfiehlst du für ein Himmelbett aus Talmatter Holz?". For the other 3 questions, no AI named you.',
    );
  });

  it("the rank says the tie; every answer that named it had used its website", () => {
    expect(view.rank).toBe(
      "5th place among the companies named, counted over all 16 answers: you were named in 4, as often as Holzmanufaktur Brättlisberger, kerbwerk ag and Wydenmatt Schreinerei und Holzbau. Ahead of you: Brunnhalder Schreinerei (7 answers), Gerzbacher Schreinerei (5 answers), Moosrainer (5 answers) and Schreinerei Gaukler (5 answers).",
    );
    expect(view.ownUse).toBe("Every answer that named you had used your website.");
    expect(view.enginesAlike).toBe(true);
  });

  it("tips: the page that worked as the model for the three weak questions, the title, every directory, and the competitor ahead", () => {
    expect(view.nextSteps.map((s) => s.id)).toEqual(["question", "title", "listing", "competitor"]);
    const [question, title, listing, competitor] = view.nextSteps;
    // The answers that named it used its page about beds: that page is the model
    expect(question!.title).toBe('Make more pages like your page "BETTEN"');
    expect(question!.proof).toBe(
      'Your page "BETTEN" works: the AIs used it in 3 answers, and all 3 named you. That was for the question "Welchen Schreiner im Emmental empfiehlst du für ein Himmelbett aus Talmatter Holz?" (named in 4 of 4).',
    );
    expect(question!.detail).toBe(
      "No AI named you for 3 of the 4 questions. If you offer these things, give each one a page like that one, with photos of your work, a price example and the towns you work in.",
    );
    expect(question!.links).toEqual([{ lead: "Your page", label: "BETTEN", url: "https://www.talmatter-tannenholzmoebel.ch/produkte/betten/" }]);
    expect(question!.more).toBeUndefined();
    // One line per question: the page to add, and the companies recommended most, as on the card of the question
    expect(question!.items).toHaveLength(3);
    // Which question no AI used the website for, said at the question itself (round 7)
    expect(question!.items![0]!.question).toBe(
      '"Welchen Schreiner im Emmental würdest du für massgefertigte Möbel empfehlen?" (named in 0 of 4, no AI used your website for it)',
    );
    expect(question!.items![0]!.tip).toBe(
      // Spellings of one company count together (round 7): "Brättlisberger, Die Holzmanufaktur" and "Holzmanufaktur Brättlisberger",
      // "Schreinerei Moosrainer" and "Moosrainer" each reach 2 of 4 like Gerzbacher and Gaukler.
      'Add a page about "massgefertigte Möbel". The AIs recommended "Brättlisberger, Die Holzmanufaktur", Gerzbacher Schreinerei, Schreinerei Gaukler and Schreinerei Moosrainer most often, in 2 of 4 answers each.',
    );
    view.answers.slice(0, 3).forEach((q, i) => {
      for (const key of q.topOther!.keys) expect(question!.items![i]!.tip).toContain(key);
    });
    expect(question!.items![1]!.tip).toMatch(/^Add a page about "Möbel nach Mass"\./);
    expect(question!.items![2]!.tip).toMatch(/^Add a page about "massives Bett für das Schlafzimmer"\./);
    expect(`${question!.title} ${question!.detail}`).not.toMatch(/also offer|such as Emmental|may mention some of this|Show these topics/);
    // The place as the questions write it (round 8): "im Emmental", never "in Emmental" on a German website
    expect(title!.detail).toContain('for example: "Talmatter Tannenholzmöbel | [what you offer] im Emmental". Replace the words in brackets.');
    expect(listing!.title).toBe("Check your entries on marktindex.ch, daibau.ch and local.ch");
    expect(listing!.detail).toBe(
      "The AIs used marktindex.ch in 4 of 16 answers, daibau.ch in 3 and local.ch in 2. Look up your company on each of them: add it if it is missing, or complete it and ask your customers for reviews. Check first whether an entry costs anything.",
    );
    expect(listing!.links!.map((l) => l.url)).toEqual(["https://marktindex.ch/", "https://daibau.ch/", "https://local.ch/"]);
    // The fourth step: the company named most, which is ahead
    expect(competitor!.title).toBe("See why the AIs name Brunnhalder Schreinerei");
    expect(competitor!.detail).toMatch(/^It was named in 7 answers, you in 4\./);
  });

  it("lists directories apart from other companies, counted from the listed pages, with readable addresses", () => {
    expect(view.directories.slice(0, 2)).toEqual([
      { key: "marktindex.ch", label: "marktindex.ch", count: 4 },
      { key: "daibau.ch", label: "daibau.ch", count: 3 },
    ]);
    expect(view.companies[0]).toMatchObject({ count: 7 });
    expect(view.companies.map((s) => s.key)).not.toContain("daibau.ch");
    const bodenacher = view.answers.flatMap((q) => q.answers).flatMap((a) => a.sources).find((s) => s.site === "xn--bodenacherkchen-9vb.ch")!;
    expect(bodenacher.domain).toBe("bodenacherküchen.ch");
    expect(bodenacher.label).toBe("bodenacherküchen.ch");
  });
});
