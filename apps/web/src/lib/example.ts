// The example on the home page and in its share image, in ONE place: the card, the share image and every number in the texts
// of the home page come from here. Only numbers from a real run, never invented; change them only together with the README.
//
// Today: a REAL free check of typeform.com (2 December 2026, about 05:45 UTC, exactly the free check of this site: 4 drafted
// questions, each asked once to the 4 AIs, cheap tier, competitors read by name). The README shows the same run as the
// command line prints it, and /example shows every answer of it (example-result.json).
import { joinList } from "./format";
import { QUESTION_COUNT } from "./limits";
import { rate } from "./stats";
import { ordinal, verdictFor } from "./verdict";

export interface ExampleCheck {
  domain: string;
  /** "1 December 2026" */
  date: string;
  /** "free": a free check on this site. "command line": a check with the open source tool and an own key. */
  kind: "free" | "command line";
  /** What a developer types to run the same check, shown small. */
  command: string;
  market: string;
  /** The questions as they were asked; empty when the run did not record them. */
  questions: string[];
  questionCount: number;
  ais: number;
  /** Per AI: answers that named the company, of usable answers. */
  rows: { name: string; hits: number; total: number }[];
  named: { hits: number; total: number };
  /**
   * The general questions alone (what most customers ask first), as the rating of the result page counts them: answers that
   * named the company, of usable answers to them. Null for a run without kinds of questions.
   */
  general: { hits: number; total: number } | null;
  /** Answers in which the own website was among the sources. */
  cited: number;
  /** How the other companies were counted: by name (free check today) or only by web address (before 1 December 2026). */
  competitorsBy: "names" | "domains";
  /** The most named other companies (or websites), most named first. */
  competitors: { key: string; count: number }[];
  /** What the run cost in AI fees, as text with two decimals. */
  costUsd: string;
  seconds: number;
}

export const EXAMPLE_CHECK: ExampleCheck = {
  domain: "typeform.com",
  date: "2 December 2026",
  kind: "free",
  command: "seenstat check typeform.com --budget 1",
  market: "United States",
  questions: [
    "Which online form builder would you recommend?",
    "Which form builder with automated workflows would you recommend?",
    "Which form builder would you recommend for collecting video and audio responses?",
    "Which form builder would you recommend for a high response rate?",
  ],
  questionCount: 4,
  ais: 4,
  rows: [
    { name: "ChatGPT", hits: 3, total: 4 },
    { name: "Claude", hits: 3, total: 4 },
    { name: "Gemini", hits: 4, total: 4 },
    { name: "Perplexity", hits: 4, total: 4 },
  ],
  named: { hits: 14, total: 16 },
  general: { hits: 6, total: 8 },
  cited: 5,
  competitorsBy: "names",
  competitors: [
    { key: "Jotform", count: 11 },
    { key: "Tally", count: 9 },
    { key: "Fillout", count: 8 },
  ],
  costUsd: "0.49",
  seconds: 67,
};

/** The texts of the example card and share image, made from the numbers above. */
export function exampleTexts(ex: ExampleCheck = EXAMPLE_CHECK) {
  const unit = ex.competitorsBy === "names" ? "company" : "website";
  const ahead = ex.competitors.filter((c) => c.count > ex.named.hits);
  const tied = ex.competitors.filter((c) => c.count === ex.named.hits);
  const top = ex.competitors[0];
  const answersText = (n: number) => (n === 1 ? "1 answer" : `${n} answers`);
  // As on the result page (round 8): the rating from the general questions when the run has them, the tie said as a tie
  const rating = ex.general ? verdictFor(rate(ex.general.hits, ex.general.total), { general: true }) : verdictFor(rate(ex.named.hits, ex.named.total));
  const withTied = tied.length > 0 ? `, together with ${joinList(tied.map((c) => c.key))}` : "";
  return {
    title: ex.kind === "free" ? "Free check" : "Earlier check",
    /** Under the title: what kind of run this was. */
    kindNote:
      ex.kind === "free"
        ? null
        : `An earlier measurement with the command line tool, from before Seenstat read company names. The free check asks ${QUESTION_COUNT} questions and names the companies.`,
    setup: `${ex.market}, ${ex.questionCount} questions, each asked once to ${ex.ais} AIs`,
    verdict: rating.label,
    /** The rating without "for general questions", for the share image, where the next line says it. */
    verdictShort: verdictFor(rate(ex.general?.hits ?? ex.named.hits, ex.general?.total ?? ex.named.total)).label,
    /** The count the rating comes from, when it is the general questions. */
    general: ex.general ? `General questions: named in ${ex.general.hits} of ${answersText(ex.general.total)}` : null,
    named: ex.general ? `All questions: named in ${ex.named.hits} of ${answersText(ex.named.total)}` : `Named in ${ex.named.hits} of ${answersText(ex.named.total)}`,
    /** The same two counts, short enough for one line of the share image. */
    generalShort: ex.general ? `General questions: ${ex.general.hits} of ${answersText(ex.general.total)}` : null,
    namedShort: ex.general ? `All questions: ${ex.named.hits} of ${answersText(ex.named.total)}` : `Named in ${ex.named.hits} of ${answersText(ex.named.total)}`,
    rank: !top
      ? `No other ${unit} was named.`
      : ahead.length === 0
        ? `No other ${unit} was named more often${withTied ? `; as often: ${joinList(tied.map((c) => c.key))}` : ""}.`
        : `${ordinal(ahead.length + 1)} most named ${unit}${withTied}, after ${joinList(ahead.map((c) => `${c.key} (${c.count} of ${ex.named.total})`))}.`,
    alsoTitle: ex.competitorsBy === "names" ? "Also recommended" : "Websites also named",
    // A non-breaking space keeps a name and its count on one line; never a number without its unit
    also: joinList(ex.competitors.map((c) => `${c.key}\u00a0(${answersText(c.count).replace(" ", "\u00a0")})`)),
    cited: `The AIs used ${ex.domain} in ${answersText(ex.cited)}.`,
    cost:
      ex.kind === "free"
        ? `This check cost us ${ex.costUsd} USD. For you it is free.`
        : `This check cost ${ex.costUsd} USD in AI fees. The free check on this site costs you nothing.`,
    /** For the open source section: the price of the example per answer. */
    costPerAnswers: `${ex.costUsd} USD for ${answersText(ex.named.total)}`,
  };
}
