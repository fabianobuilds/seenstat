import { describe, expect, it } from "vitest";
import { companyList, companyName } from "@/lib/format";
import { rate } from "@/lib/stats";
import {
  countedText,
  focusLine,
  likelyRange,
  levelsBetween,
  likelyText,
  OFTEN_FROM,
  ordinal,
  originText,
  questionsNote,
  rangeSentence,
  rankSentence,
  RARELY_BELOW,
  shareLines,
  shareSentence,
  VERDICT_LEGEND,
  VERDICT_LEGEND_GENERAL,
  verdictBasis,
  verdictFor,
  verdictLevel,
} from "@/lib/verdict";

describe("verdict", () => {
  it("uses fixed limits: none, below a quarter rarely, below half sometimes, from half often", () => {
    expect(RARELY_BELOW).toBe(0.25);
    expect(OFTEN_FROM).toBe(0.5);
    const cases: [number, number, string][] = [
      [0, 16, "Not named"],
      [1, 16, "Rarely named"],
      [3, 16, "Rarely named"],
      [4, 16, "Sometimes named"],
      [7, 16, "Sometimes named"],
      [8, 16, "Often named"],
      [16, 16, "Often named"],
      [0, 4, "Not named"],
      [1, 4, "Sometimes named"],
      [12, 12, "Often named"],
      [0, 0, "No usable answers"],
    ];
    for (const [hits, total, label] of cases) expect(verdictFor(rate(hits, total)).label, `${hits} of ${total}`).toBe(label);
    expect(verdictLevel(rate(2, 16))).toBe("rare");
  });

  it("explains every label in a small legend, 'Not named' too", () => {
    expect(VERDICT_LEGEND).toBe(
      "Often = in half or more of the answers. Sometimes = in a quarter or more. Rarely = in at least one, but fewer than a quarter. Not named = in none of the answers.",
    );
    expect(VERDICT_LEGEND_GENERAL).toBe(
      "The levels count the answers to the general questions. Often = in half or more of those answers. Sometimes = in a quarter or more. Rarely = in at least one, but fewer than a quarter. Not named = in none of those answers.",
    );
    // People do not say "verdict": the word is in no text the page shows
    for (const text of [VERDICT_LEGEND, VERDICT_LEGEND_GENERAL, rangeSentence(rate(1, 12))!, questionsNote(4, true)]) {
      expect(text).not.toMatch(/verdict/i);
    }
  });

  it("ranks the company among all companies named, in the same unit, with its place said outright", () => {
    const others = [
      { key: "Brunnhalder Schreinerei AG", count: 9 },
      { key: "holzfux", count: 6 },
    ];
    // Round 7: what is counted (all answers), the own number in the same line, every number with its unit
    expect(rankSentence(8, others, 16, "names")).toBe(
      "2nd place among the companies named, counted over all 16 answers: you were named in 8. Ahead of you: Brunnhalder Schreinerei AG (9 answers).",
    );
    expect(rankSentence(5, others, 16, "names")).toBe(
      "3rd place among the companies named, counted over all 16 answers: you were named in 5. Ahead of you: Brunnhalder Schreinerei AG (9 answers) and holzfux (6 answers).",
    );
    expect(rankSentence(10, others, 16, "names")).toBe(
      "1st place among the companies named, counted over all 16 answers: you were named in 10. Next: Brunnhalder Schreinerei AG (9 answers).",
    );
    // First together with another company: also a place
    expect(rankSentence(9, others, 16, "names")).toBe(
      "1st place among the companies named, counted over all 16 answers: you were named in 9, as often as Brunnhalder Schreinerei AG.",
    );
    expect(rankSentence(1, [{ key: "Rival", count: 1 }, { key: "Other", count: 1 }], 4, "names")).not.toMatch(/\(\d+\)/);
    expect(rankSentence(0, others, 16, "names")).toBe("No AI named you. The most named company was Brunnhalder Schreinerei AG: 9 of 16 answers.");
    expect(rankSentence(2, [{ key: "atlassian.com", count: 4 }], 12, "domains")).toBe(
      "2nd place among the websites named, counted over all 12 answers: you were named in 2. Ahead of you: atlassian.com (4 answers).",
    );
    expect(rankSentence(2, [{ key: "Rival", count: 1 }], 12, "names")).toContain("Next: Rival (1 answer).");
    expect(rankSentence(3, [], 16, "names")).toBe("The AIs recommended no other companies.");
    expect(rankSentence(3, [], 16, "domains")).toBe("The AIs named no other websites.");
    expect(rankSentence(0, others, 0, "names")).toBeNull();
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
  });

  it("says a tie as a tie, with the place: the carpentry case, 5th together with another", () => {
    const others = [
      { key: "Brunnhalder Schreinerei", count: 7 },
      { key: "Gerzbacher Schreinerei", count: 5 },
      { key: "Moosrainer", count: 5 },
      { key: "Schreinerei Gaukler", count: 5 },
      { key: "Wydenmatt Schreinerei und Holzbau", count: 4 },
      { key: "Himmelbetten.ch", count: 2 },
    ];
    expect(rankSentence(4, others, 16, "names")).toBe(
      "5th place among the companies named, counted over all 16 answers: you were named in 4, as often as Wydenmatt Schreinerei und Holzbau. Ahead of you: Brunnhalder Schreinerei (7 answers), Gerzbacher Schreinerei (5 answers), Moosrainer (5 answers) and Schreinerei Gaukler (5 answers).",
    );
    // Many tied: at most five names in a line, else four and how many more (round 8), never "and 1 other"
    const many = Array.from({ length: 10 }, (_, i) => ({ key: `Firm ${i + 1}`, count: 2 }));
    expect(rankSentence(2, many, 16, "names")).toBe(
      "1st place among the companies named, counted over all 16 answers: you were named in 2, as often as Firm 1, Firm 2, Firm 3, Firm 4 and 6 others.",
    );
    expect(rankSentence(2, many.slice(0, 5), 16, "names")).toContain("as often as Firm 1, Firm 2, Firm 3, Firm 4 and Firm 5.");
    expect(rankSentence(2, many.slice(0, 6), 16, "names")).toContain("as often as Firm 1, Firm 2, Firm 3, Firm 4 and 2 others.");
    // Many ahead: four with their counts, then how many more (at most five companies in a line)
    const ahead = Array.from({ length: 10 }, (_, i) => ({ key: `Firm ${i + 1}`, count: 12 - i }));
    expect(rankSentence(1, ahead, 16, "names")).toBe(
      "11th place among the companies named, counted over all 16 answers: you were named in 1. Ahead of you: Firm 1 (12 answers), Firm 2 (11 answers), Firm 3 (10 answers), Firm 4 (9 answers) and 6 others.",
    );
  });

  it("a name with a comma goes in quotes, so it does not read as two companies", () => {
    const others = [
      { key: "Brättlisberger, Die Holzmanufaktur", count: 6 },
      { key: "Wydenmatt Schreinerei und Holzbau", count: 6 },
      { key: "Moos and Rainer", count: 3 },
    ];
    expect(rankSentence(3, others, 16, "names")).toBe(
      '3rd place among the companies named, counted over all 16 answers: you were named in 3, as often as "Moos and Rainer". Ahead of you: "Brättlisberger, Die Holzmanufaktur" (6 answers) and Wydenmatt Schreinerei und Holzbau (6 answers).',
    );
    expect(companyList(["Brättlisberger, Die Holzmanufaktur", "Wydenmatt Schreinerei und Holzbau"])).toBe(
      '"Brättlisberger, Die Holzmanufaktur" and Wydenmatt Schreinerei und Holzbau',
    );
    expect(companyName("Kerbwerk AG")).toBe("Kerbwerk AG");
  });

  it("says where the number of answers comes from", () => {
    expect(originText(4, 4)).toBe("4 questions, each asked to 4 AIs");
    expect(originText(3, 4, 2)).toBe("3 questions, each asked 2 times to 4 AIs");
    expect(originText(1, 4)).toBe("1 question, asked to 4 AIs");
  });

  it("turns the 95 % range into counts for these questions, without promising the next check", () => {
    expect(likelyRange(rate(1, 4))).toEqual({ low: 0, high: 3 });
    expect(likelyText(rate(1, 4))).toBe("likely 0 to 3 of 4");
    expect(likelyRange(rate(8, 16))).toEqual({ low: 4, high: 12 });
    expect(likelyRange(rate(0, 4))).toEqual({ low: 0, high: 2 });
    expect(likelyRange(rate(4, 4))).toEqual({ low: 2, high: 4 });
    expect(likelyRange(rate(0, 0))).toEqual({ low: 0, high: 0 });
    // The range reaches other levels of the rating: say calmly how far it could move (round 7), never a list of other labels
    expect(rangeSentence(rate(4, 16))).toBe(
      "Asked again, the same questions would likely give 2 to 8 of 16. With so few answers, the next check could come out one level higher or lower.",
    );
    expect(rangeSentence(rate(1, 12))).toBe(
      "Asked again, the same questions would likely give 0 to 4 of 12. With so few answers, the next check could come out one level higher or lower.",
    );
    expect(rangeSentence(rate(3, 12))).toBe(
      "Asked again, the same questions would likely give 1 to 6 of 12. With so few answers, the next check could come out one level higher or lower.",
    );
    // Only up, or more than one level up
    expect(rangeSentence(rate(0, 12))).toBe(
      "Asked again, the same questions would likely give 0 to 3 of 12. With so few answers, the next check could come out up to two levels higher.",
    );
    expect(rangeSentence(rate(10, 16))).toBe(
      "Asked again, the same questions would likely give 6 to 13 of 16. With so few answers, the next check could come out one level lower.",
    );
    expect(rangeSentence(rate(3, 12))).not.toMatch(/could also read/);
    // One level only: still that level
    expect(rangeSentence(rate(15, 16))).toBe('Asked again, the same questions would likely give 11 to 16 of 16. That would still read "Often named".');
    expect(levelsBetween(0, 4, 12)).toEqual(["none", "rare", "sometimes"]);
    expect(rangeSentence(rate(0, 0))).toBeNull();
    // "could", never a promise
    expect(rangeSentence(rate(4, 16))).not.toMatch(/\bwill\b|next time/i);
    expect(questionsNote(4, true)).toBe("These 4 questions come from your homepage. Other questions about your business could give other numbers.");
    expect(questionsNote(1, false)).toBe("This question comes from your website. Other questions about your business could give other numbers.");
    // The measured count is always inside
    for (let total = 1; total <= 20; total++) {
      for (let hits = 0; hits <= total; hits++) {
        const { low, high } = likelyRange(rate(hits, total));
        expect(low <= hits && hits <= high, `${hits} of ${total}`).toBe(true);
      }
    }
  });

  it("says by which name it counted", () => {
    expect(countedText(["Linear"], "linear.app")).toBe("An answer counts as naming you if it says “Linear” or linear.app");
    expect(countedText(["Acme", "Acme Tools", "acme"], "acme.com")).toBe("An answer counts as naming you if it says “Acme”, “Acme Tools” or acme.com");
    expect(countedText([], "acme.com")).toBe("An answer counts as naming you if it says acme.com");
    expect(countedText(["acme.com"], "acme.com")).toBe("An answer counts as naming you if it says acme.com");
  });
});

describe("verdict by kind of question", () => {
  const SCHREINEREI = [
    "Welchen Schreiner im Emmental würdest du für massgefertigte Möbel empfehlen?",
    "Welche Schreinerei im Emmental empfiehlst du für Möbel nach Mass?",
    "Welchen Schreiner im Emmental empfiehlst du für ein massives Bett für das Schlafzimmer?",
    "Welchen Schreiner im Emmental empfiehlst du für ein Himmelbett aus Talmatter Holz?",
  ];
  const counts = (kinds: ("general" | "specialty" | null)[], named: number[]) =>
    SCHREINEREI.map((question, i) => ({ question, kind: kinds[i]!, named: named[i]!, counted: 4 }));

  it("takes the level from the general questions and gives both numbers below", () => {
    const basis = verdictBasis(counts(["general", "general", "general", "specialty"], [0, 0, 0, 4]), rate(4, 16));
    expect(basis.byKind).toBe(true);
    // The label says that it counts the general questions: never "Not named" above "Named in 4 of 16"
    expect(verdictFor(basis.rate, { general: basis.byKind }).label).toBe("Not named for general questions");
    expect(basis.kindsLine).toBe("General questions: named in 0 of 12 answers. Your specialty: 4 of 4.");
    expect(VERDICT_LEGEND_GENERAL).toMatch(/^The levels count the answers to the general questions/);
    // Named for the general questions too
    const better = verdictBasis(counts(["general", "general", "specialty", "general"], [2, 1, 4, 1]), rate(8, 16));
    expect(verdictFor(better.rate, { general: true }).label).toBe("Sometimes named for general questions");
    expect(verdictFor(rate(1, 12), { general: true }).label).toBe("Rarely named for general questions");
    expect(verdictFor(rate(12, 12), { general: true }).label).toBe("Often named for general questions");
    expect(verdictFor(rate(0, 0), { general: true }).label).toBe("No usable answers");
    expect(better.kindsLine).toBe("General questions: named in 4 of 12 answers. Your specialty: 4 of 4.");
  });

  it("without kinds (older results, own questions) the level comes from all answers, as before", () => {
    const basis = verdictBasis(counts([null, null, null, null], [0, 0, 0, 4]), rate(4, 16));
    expect(basis.byKind).toBe(false);
    expect(verdictFor(basis.rate).label).toBe("Sometimes named");
    expect(basis.kindsLine).toBeNull();
    // Only general questions: the level is the same as from all answers, no second line
    const general = verdictBasis(counts(["general", "general", "general", "general"], [1, 1, 1, 1]), rate(4, 16));
    expect(general.byKind).toBe(true);
    expect(general.kindsLine).toBeNull();
    expect(verdictFor(general.rate).label).toBe("Sometimes named");
    // Kinds known for only some questions count as unknown
    expect(verdictBasis(counts(["general", null, "general", "specialty"], [0, 0, 0, 4]), rate(4, 16)).byKind).toBe(false);
  });

  it("says when the times you were named come from one question", () => {
    const plain = counts([null, null, null, null], [0, 0, 0, 4]);
    expect(focusLine(plain)).toBe(
      'All 4 times you were named, it was for one question: "Welchen Schreiner im Emmental empfiehlst du für ein Himmelbett aus Talmatter Holz?". For the other 3 questions, no AI named you.',
    );
    expect(focusLine(counts([null, null, null, null], [1, 0, 0, 3]))).toBe(
      '3 of the 4 times you were named, it was for one question: "Welchen Schreiner im Emmental empfiehlst du für ein Himmelbett aus Talmatter Holz?". For the other 3 questions, you were named only once.',
    );
    // Spread over the questions, or too few: no line
    expect(focusLine(counts([null, null, null, null], [2, 1, 1, 4]))).toBeNull();
    expect(focusLine(counts([null, null, null, null], [0, 0, 0, 1]))).toBeNull();
    expect(focusLine(counts([null, null, null, null], [0, 0, 0, 0]))).toBeNull();
  });
});

describe("text for sharing", () => {
  const engines = "ChatGPT, Claude, Gemini and Perplexity";

  it("never says 'Not named' and 'was named' at once: with kinds it names the general and the specialty count", () => {
    const kinds = { general: { named: 0, counted: 12 }, specialty: { named: 3, counted: 4 } };
    const verdict = verdictFor(rate(0, 12), { general: true });
    const text = shareSentence({ domain: "talmatter-tannenholzmoebel.ch", verdict, overall: rate(3, 16), kinds, engines });
    expect(text).toBe(
      "Not named for general questions: ChatGPT, Claude, Gemini and Perplexity named talmatter-tannenholzmoebel.ch in 0 of 12 answers to general questions and in 3 of 4 for its specialty.",
    );
    expect(text).not.toMatch(/Not named: .* was named/);
    expect(shareLines({ verdict, overall: rate(3, 16), kinds })).toEqual({
      headline: "Not named for general questions",
      detail: "0 of 12 general answers, 3 of 4 for its specialty",
    });
  });

  it("without kinds: the verdict of all answers and their count", () => {
    const verdict = verdictFor(rate(15, 16));
    expect(shareSentence({ domain: "example.com", verdict, overall: rate(15, 16), kinds: null, engines })).toBe(
      "Often named: ChatGPT, Claude, Gemini and Perplexity named example.com in 15 of 16 answers.",
    );
    expect(shareLines({ verdict, overall: rate(15, 16), kinds: null })).toEqual({ headline: "Often named", detail: "named in 15 of 16 AI answers" });
  });
});
