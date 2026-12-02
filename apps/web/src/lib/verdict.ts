// The verdict on top of a result, in everyday words, from fixed limits. No AI call, no judgement beyond these numbers.
import type { Rate } from "@seenstat/core";
import type { CompetitorMethod } from "./core-extra";
import { companyName, joinList, MAX_NAMES_IN_LINE, namesInLine, ordinal } from "./format";
import { rate } from "./stats";

export type VerdictLevel = "none" | "rare" | "sometimes" | "often" | "unknown";

/** Below this share of answers: "Rarely named". */
export const RARELY_BELOW = 0.25;
/** From this share of answers on: "Often named". In between: "Sometimes named". */
export const OFTEN_FROM = 0.5;

export const VERDICT_LABELS: Record<VerdictLevel, string> = {
  none: "Not named",
  rare: "Rarely named",
  sometimes: "Sometimes named",
  often: "Often named",
  unknown: "No usable answers",
};

/** The limits behind the labels, in words, shown small under the verdict. Every label is in it, "Not named" too. */
export const VERDICT_LEGEND = `Often = in half or more of the answers. Sometimes = in a quarter or more. Rarely = in at least one, but fewer than a quarter. Not named = in none of the answers.`;

/**
 * The legend when the verdict comes from the general questions only. Never the word "verdict": people do not use it. What the
 * general questions are is said on top, right under the rating (verdictIntro), so the legend only gives the limits.
 */
export const VERDICT_LEGEND_GENERAL = `The levels count the answers to the general questions. Often = in half or more of those answers. Sometimes = in a quarter or more. Rarely = in at least one, but fewer than a quarter. Not named = in none of those answers.`;

/** Where each level stands among the four, and what it means, in everyday words. */
const LEVEL_PLACES: Record<Exclude<VerdictLevel, "unknown">, string> = {
  none: `"Not named" is the lowest of four levels (Not named, Rarely, Sometimes, Often): none of these answers named you.`,
  rare: `"Rarely" is the second of four levels (Not named, Rarely, Sometimes, Often): fewer than 1 in 4 of these answers named you.`,
  sometimes: `"Sometimes" is the third of four levels (Not named, Rarely, Sometimes, Often): between 1 in 4 and 1 in 2 of these answers named you.`,
  often: `"Often" is the highest of four levels (Not named, Rarely, Sometimes, Often): half of these answers or more named you.`,
};

/**
 * Right under the rating, before any number (round 8): what the general questions are, with one of them as an example, and
 * where the level stands among the four ("Sometimes" is the third of four). Null without usable answers.
 */
export function verdictIntro(level: VerdictLevel, options: { general: boolean; example?: string | null }): string | null {
  if (level === "unknown") return null;
  const example = options.example?.trim();
  const basis = options.general
    ? `This rating counts only the general questions: the ones most customers ask first${example ? `, like "${example}"` : ""}. `
    : "";
  return `${basis}${LEVEL_PLACES[level]}`;
}

/** Added to the label when the verdict counts only the general questions: "Not named for general questions". */
export const GENERAL_SUFFIX = " for general questions";

export function verdictLevel(mentioned: Rate): VerdictLevel {
  if (mentioned.total <= 0) return "unknown";
  if (mentioned.hits <= 0) return "none";
  const share = mentioned.hits / mentioned.total;
  if (share < RARELY_BELOW) return "rare";
  if (share < OFTEN_FROM) return "sometimes";
  return "often";
}

export interface Verdict {
  level: VerdictLevel;
  label: string;
}

/**
 * The verdict from a count. With `general`, the count is the general questions only, and the label says so ("Not named for
 * general questions"), so it never reads as the whole result when the company was named for its specialty.
 */
export function verdictFor(mentioned: Rate, options: { general?: boolean } = {}): Verdict {
  const level = verdictLevel(mentioned);
  const label = VERDICT_LABELS[level];
  return { level, label: options.general && level !== "unknown" ? `${label}${GENERAL_SUFFIX}` : label };
}

export { ordinal };

const answersText = (n: number) => (n === 1 ? "1 answer" : `${n} answers`);

/** "A, B and C", or the first four and how many more: at most five names in a line, never "and 1 other" (round 8). */
function namesList(keys: readonly string[]): string {
  return namesInLine(keys);
}

/** "A (7 answers), B (5 answers) and C (5 answers)", at most five, else the first four and how many more. Never a number without its unit. */
function countedList(entries: readonly { key: string; count: number }[]): string {
  const all = entries.map((e) => `${companyName(e.key)} (${answersText(e.count)})`);
  if (all.length <= MAX_NAMES_IN_LINE) return joinList(all);
  const shown = all.slice(0, MAX_NAMES_IN_LINE - 1);
  return `${shown.join(", ")} and ${all.length - shown.length} others`;
}

/**
 * Where the company stands among all companies the AIs named, counted over all answers and in the same unit (answers that name
 * it), with the own count in the same line and ties said as ties, e.g. "5th place among the companies named, counted over all 16
 * answers: you were named in 4, as often as Moosrainer. Ahead of you: Brunnhalder Schreinerei (6 answers) and Gerzbacher
 * Schreinerei (5 answers)." The place is 1 plus the companies named more often. `others` are all other companies (or websites),
 * most named first, the own one left out. Null without usable answers.
 */
export function rankSentence(
  own: number,
  others: readonly { key: string; count: number }[],
  totalAnswers: number,
  method: CompetitorMethod,
): string | null {
  if (totalAnswers <= 0) return null;
  const units = method === "names" ? "companies" : "websites";
  const unit = method === "names" ? "company" : "website";
  const top = others[0];
  if (!top) return method === "names" ? "The AIs recommended no other companies." : "The AIs named no other websites.";
  if (own <= 0) return `No AI named you. The most named ${unit} was ${companyName(top.key)}: ${top.count} of ${totalAnswers} answers.`;
  const ahead = others.filter((o) => o.count > own);
  const tied = others.filter((o) => o.count === own);
  const place = `${ordinal(ahead.length + 1)} place among the ${units} named, counted over all ${totalAnswers} answers`;
  const you = `you were named in ${own}${tied.length > 0 ? `, as often as ${namesList(tied.map((t) => t.key))}` : ""}`;
  if (ahead.length === 0) {
    const next = tied.length === 0 ? ` Next: ${companyName(top.key)} (${answersText(top.count)}).` : "";
    return `${place}: ${you}.${next}`;
  }
  return `${place}: ${you}. Ahead of you: ${countedList(ahead)}.`;
}

/** Where the number of answers comes from: "4 questions, each asked to 4 AIs". */
export function originText(questions: number, ais: number, runs = 1): string {
  const asked = runs > 1 ? `asked ${runs} times to` : "asked to";
  const aiText = ais === 1 ? "1 AI" : `${ais} AIs`;
  return questions === 1 ? `1 question, ${asked} ${aiText}` : `${questions} questions, each ${asked} ${aiText}`;
}

/**
 * The 95 % range (Wilson) of a count turned into counts and rounded, always including the measured count: how many of the same
 * number of answers would likely name the company if THESE questions were asked again. It is no forecast of a new check: a new
 * check writes new questions, and the answers to one question depend on each other. 1 of 4 gives 0 to 3; 8 of 16 gives 4 to 12.
 */
export function likelyRange(rate: Rate): { low: number; high: number } {
  if (rate.total <= 0) return { low: 0, high: 0 };
  const low = Math.max(0, Math.min(rate.hits, Math.round(rate.ci95[0] * rate.total)));
  const high = Math.min(rate.total, Math.max(rate.hits, Math.round(rate.ci95[1] * rate.total)));
  return { low, high };
}

/** "likely 0 to 3 of 4", or "likely 4 of 4" when the range is one number. */
export function likelyText(rate: Rate): string {
  const { low, high } = likelyRange(rate);
  return low === high ? `likely ${low} of ${rate.total}` : `likely ${low} to ${high} of ${rate.total}`;
}

/** The levels a count can have between `low` and `high` of `total` answers, in order: ["none", "rare", "sometimes"]. */
export function levelsBetween(low: number, high: number, total: number): VerdictLevel[] {
  const levels: VerdictLevel[] = [];
  for (let hits = low; hits <= high; hits++) {
    const level = verdictLevel(rate(hits, total));
    if (!levels.includes(level)) levels.push(level);
  }
  return levels;
}

const LEVEL_ORDER: VerdictLevel[] = ["none", "rare", "sometimes", "often"];
const levelsText = (n: number) => (n === 1 ? "one level" : `${n === 2 ? "two" : "three"} levels`);

/**
 * Under the count the rating comes from: how many of the same answers would likely name the company if THESE questions were
 * asked again, and, when that reaches another level of the rating, a calm sentence on how far it could move: "Asked again, the
 * same questions would likely give 1 to 6 of 12. With so few answers, the next check could come out one level higher or lower."
 * "could", never a promise.
 */
export function rangeSentence(rate: Rate): string | null {
  if (rate.total <= 0) return null;
  const { low, high } = likelyRange(rate);
  const span = low === high ? `${low} of ${rate.total}` : `${low} to ${high} of ${rate.total}`;
  const level = verdictLevel(rate);
  const reached = levelsBetween(low, high, rate.total).map((l) => LEVEL_ORDER.indexOf(l)).filter((i) => i >= 0);
  const here = LEVEL_ORDER.indexOf(level);
  const up = Math.max(here, ...reached) - here;
  const down = here - Math.min(here, ...reached);
  let reads: string;
  if (up === 0 && down === 0) reads = ` That would still read "${VERDICT_LABELS[level]}".`;
  else if (up === down) reads = ` With so few answers, the next check could come out ${levelsText(up)} higher or lower.`;
  else if (down === 0) reads = ` With so few answers, the next check could come out ${up > 1 ? "up to " : ""}${levelsText(up)} higher.`;
  else if (up === 0) reads = ` With so few answers, the next check could come out ${down > 1 ? "up to " : ""}${levelsText(down)} lower.`;
  else reads = ` With so few answers, the next check could come out ${levelsText(down)} lower or ${levelsText(up)} higher.`;
  return `Asked again, the same questions would likely give ${span}.${reads}`;
}

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n);

/** One AI with its count, as the section "By AI" shows it. */
export interface EngineCount {
  label: string;
  mentioned: Rate;
}

/** Ranges of all measured AIs overlap pairwise: the counts do not clearly differ. */
function rangesOverlap(rows: readonly EngineCount[]): boolean {
  const highestLow = Math.max(...rows.map((e) => e.mentioned.ci95[0]));
  const lowestHigh = Math.min(...rows.map((e) => e.mentioned.ci95[1]));
  return highestLow <= lowestHigh;
}

/** "in 3 of 4 answers", "in all 4 answers", "in none of 4 answers" */
function inAnswers(hits: number, total: number): string {
  if (hits === 0) return `in none of ${answersText(total)}`;
  if (hits === total) return total === 1 ? "in its only answer" : `in all ${total} answers`;
  return `in ${hits} of ${answersText(total)}`;
}

/**
 * The sentence under "By AI", true to the bars above it. It never says "the same" when the counts differ: it names the AI that
 * named the company most and the ones that never did, and says whether the differences could be chance (the ranges overlap) or
 * are too large for that. E.g. 0, 3, 1, 0 of 4: "Claude named you most often, in 3 of 4 answers. ChatGPT and Perplexity did not
 * name you in any answer. With 4 answers each, these differences could be chance." Null without a usable answer.
 */
export function enginesSentence(rows: readonly EngineCount[]): string | null {
  const measured = rows.filter((r) => r.mentioned.total > 0);
  if (measured.length === 0) return null;
  const range = "The thin line under each bar shows the likely range for these questions if they were asked again.";
  const per = Math.max(...measured.map((r) => r.mentioned.total));
  const equalTotals = measured.every((r) => r.mentioned.total === per);
  const each = `With ${answersText(per)}${equalTotals ? "" : " or fewer"} each`;
  if (measured.length === 1) return `With only ${answersText(per)}, the number can move. ${range}`;

  const hits = measured.map((r) => r.mentioned.hits);
  const share = (r: EngineCount) => r.mentioned.hits / r.mentioned.total;
  const names = (list: readonly EngineCount[]) => joinList(list.map((r) => r.label));
  if (equalTotals && hits.every((h) => h === hits[0])) {
    const h = hits[0]!;
    const all = `All ${numberWord(measured.length)} AIs`;
    const head =
      h === 0
        ? `None of the ${numberWord(measured.length)} AIs named you, in any of its ${answersText(per)}.`
        : `${all} named you ${h === per ? `in all ${per} answers` : `in ${h} of ${answersText(per)}`}.`;
    return `${head} ${each}, the numbers can move. ${range}`;
  }

  const top = Math.max(...measured.map(share));
  const bottom = Math.min(...measured.map(share));
  const highs = measured.filter((r) => share(r) === top);
  const lows = measured.filter((r) => share(r) === bottom);
  const sameIn = (list: readonly EngineCount[]) =>
    list.every((r) => r.mentioned.hits === list[0]!.mentioned.hits && r.mentioned.total === list[0]!.mentioned.total);
  const restCount = (n: number) => (n === 1 ? "the other AI" : `the other ${numberWord(n)} AIs`);
  const theirs = (m: Rate) => (m.hits === 0 ? "in none" : m.hits === m.total ? `in all ${m.total}` : `in ${m.hits} of ${m.total}`);
  const aboveLow = measured.filter((r) => !lows.includes(r));
  const belowHigh = measured.filter((r) => !highs.includes(r));
  let facts: string;
  let oneDifference = false;
  if (lows.length === 1 && sameIn(aboveLow)) {
    // One AI below all others, which agree: "ChatGPT named you in 3 of 4 answers, the other three AIs in all 4."
    const low = lows[0]!;
    facts =
      low.mentioned.hits === 0
        ? `${low.label} did not name you in any answer, ${restCount(aboveLow.length)} named you ${theirs(aboveLow[0]!.mentioned)}.`
        : `${low.label} named you ${inAnswers(low.mentioned.hits, low.mentioned.total)}, ${restCount(aboveLow.length)} ${theirs(aboveLow[0]!.mentioned)}.`;
    oneDifference = true;
  } else if (highs.length === 1 && sameIn(belowHigh)) {
    // One AI above all others, which agree: "Claude named you in all 4 answers, the other three AIs in none."
    const high = highs[0]!;
    facts = `${high.label} named you ${inAnswers(high.mentioned.hits, high.mentioned.total)}, ${restCount(belowHigh.length)} ${theirs(belowHigh[0]!.mentioned)}.`;
    oneDifference = true;
  } else {
    const most =
      highs.length === 1
        ? `${highs[0]!.label} named you most often, ${inAnswers(highs[0]!.mentioned.hits, highs[0]!.mentioned.total)}.`
        : `${names(highs)} named you most often${sameIn(highs) ? `, ${inAnswers(highs[0]!.mentioned.hits, highs[0]!.mentioned.total)} each` : ""}.`;
    const least =
      bottom === 0
        ? `${names(lows)} did not name you in any answer.`
        : `${names(lows)} named you least${sameIn(lows) ? `, ${inAnswers(lows[0]!.mentioned.hits, lows[0]!.mentioned.total)}${lows.length > 1 ? " each" : ""}` : ""}.`;
    facts = `${most} ${least}`;
  }
  const chance = rangesOverlap(measured)
    ? `${each}, ${oneDifference ? "this difference" : "these differences"} could be chance.`
    : `${each}, a gap this large is unlikely to be chance alone.`;
  return `${facts} ${chance} ${range}`;
}

/** Under the rating: where the questions come from, in calm words. */
export function questionsNote(questions: number, fromHomepage: boolean): string {
  const these = questions === 1 ? "This question comes" : `These ${questions} questions come`;
  return `${these} from your ${fromHomepage ? "homepage" : "website"}. Other questions about your business could give other numbers.`;
}

/** One question with its kind and counts, as far as the verdict needs it. */
export interface QuestionCount {
  question: string;
  kind: "general" | "specialty" | null;
  named: number;
  counted: number;
}

/**
 * What the verdict is made from. With the kinds of the questions: the general questions (what most customers ask first), and a
 * line with both numbers. Without kinds (older results, own questions), or without a usable general answer: all answers.
 */
/** Usable answers that named the company, and all usable answers, of one kind of question. */
export interface KindCount {
  named: number;
  counted: number;
}

export interface VerdictBasis {
  rate: Rate;
  byKind: boolean;
  kindsLine: string | null;
  /** The counts per kind when the verdict comes from the general questions; specialty null without usable specialty answers. */
  kinds: { general: KindCount; specialty: KindCount | null } | null;
}

export function verdictBasis(questions: readonly QuestionCount[], overall: Rate): VerdictBasis {
  const general = questions.filter((q) => q.kind === "general");
  const specialty = questions.filter((q) => q.kind === "specialty");
  const known = questions.length > 0 && general.length + specialty.length === questions.length;
  const sum = (list: readonly QuestionCount[], field: "named" | "counted") => list.reduce((n, q) => n + q[field], 0);
  const generalCounted = sum(general, "counted");
  if (!known || generalCounted <= 0) return { rate: overall, byKind: false, kindsLine: null, kinds: null };
  const generalNamed = sum(general, "named");
  const specialtyCounted = sum(specialty, "counted");
  const specialtyNamed = sum(specialty, "named");
  const kindsLine =
    specialtyCounted > 0
      ? `General questions: named in ${generalNamed} of ${generalCounted} answers. Your specialty: ${specialtyNamed} of ${specialtyCounted}.`
      : null;
  return {
    rate: rate(generalNamed, generalCounted),
    byKind: true,
    kindsLine,
    kinds: {
      general: { named: generalNamed, counted: generalCounted },
      specialty: specialtyCounted > 0 ? { named: specialtyNamed, counted: specialtyCounted } : null,
    },
  };
}

/**
 * The text shown when the result is shared (page description and share image), from the verdict and the same counts as the
 * page, so it never says "Not named" and "was named" in one breath. Engines: "ChatGPT, Claude, Gemini and Perplexity".
 */
export function shareSentence(input: {
  domain: string;
  verdict: Verdict;
  overall: Rate;
  kinds: { general: KindCount; specialty: KindCount | null } | null;
  engines: string;
}): string {
  const { domain, verdict, overall, kinds, engines } = input;
  if (verdict.level === "unknown") return `${verdict.label}: ${domain} could not be counted, the AIs gave no usable answer.`;
  if (kinds) {
    const general = `${kinds.general.named} of ${kinds.general.counted} answers to general questions`;
    const specialty = kinds.specialty ? ` and in ${kinds.specialty.named} of ${kinds.specialty.counted} for its specialty` : "";
    return `${verdict.label}: ${engines} named ${domain} in ${general}${specialty}.`;
  }
  return `${verdict.label}: ${engines} named ${domain} in ${overall.hits} of ${overall.total} answers.`;
}

/** The two lines of the share image under the domain: the verdict, and the counts behind it. */
export function shareLines(input: {
  verdict: Verdict;
  overall: Rate;
  kinds: { general: KindCount; specialty: KindCount | null } | null;
}): { headline: string; detail: string } {
  const { verdict, overall, kinds } = input;
  if (kinds) {
    const specialty = kinds.specialty ? `, ${kinds.specialty.named} of ${kinds.specialty.counted} for its specialty` : "";
    return { headline: verdict.label, detail: `${kinds.general.named} of ${kinds.general.counted} general answers${specialty}` };
  }
  return { headline: verdict.label, detail: `named in ${overall.hits} of ${overall.total} AI answers` };
}

/**
 * When most of the times the company was named come from one question (three quarters or more), says so: the total alone would
 * read as "the AIs name me now and then". Null when it does not apply. Quotes the question as it was asked.
 */
export function focusLine(questions: readonly QuestionCount[]): string | null {
  const counted = questions.filter((q) => q.counted > 0);
  const total = counted.reduce((n, q) => n + q.named, 0);
  if (counted.length < 2 || total < 2) return null;
  let top = counted[0]!;
  for (const q of counted) if (q.named > top.named) top = q;
  if (top.named * 4 < total * 3) return null;
  const others = counted.length - 1;
  const otherText = others === 1 ? "the other question" : `the other ${others} questions`;
  const rest = total - top.named;
  if (rest === 0) {
    return `All ${total} times you were named, it was for one question: "${top.question.trim()}". For ${otherText}, no AI named you.`;
  }
  return `${top.named} of the ${total} times you were named, it was for one question: "${top.question.trim()}". For ${otherText}, you were named ${rest === 1 ? "only once" : `only ${rest} times`}.`;
}

/** "An answer counts as naming you if it says “Linear” or linear.app" from the brand terms and the domain. */
export function countedText(brandTerms: readonly string[], domain: string): string {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of brandTerms) {
    const term = raw.trim();
    const key = term.toLowerCase();
    if (!term || seen.has(key) || key === domain.toLowerCase()) continue;
    seen.add(key);
    terms.push(`“${term}”`);
  }
  const parts = [...terms, domain];
  const list = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} or ${parts[parts.length - 1]}`;
  return `An answer counts as naming you if it says ${list}`;
}
