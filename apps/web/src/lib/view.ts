// What the page and GET /api/check/[id] show of a stored check: the counts, the verdict, and every answer to read.
// Costs, durations and model versions stay in the database.
import {
  type Answer,
  type AnswerStatus,
  type CheckResult,
  countryName,
  type Engine,
  isOwn,
  languageName,
  nameKey,
  ownRules,
  type Rate,
  siteOf,
  summarize,
  termInText,
} from "@seenstat/core";
import { brandMatcher } from "./answer-text";
import { readableHost } from "./address";
import {
  competitorMethodOf,
  misspelledOf,
  type ProviderMention,
  providersOf,
  type QuestionKind,
  questionsStepOf,
  rankedDomain,
  type CompetitorMethod,
} from "./core-extra";
import { isListingSite } from "./directories";
import { joinList } from "./format";
import { ENGINE_NAMES, ENGINES, nextCheckFrom, retryFrom } from "./limits";
import { modelsText } from "./models";
import {
  type AheadCompany,
  type CompetitorPage,
  nextSteps,
  type NextStep,
  specialtyName,
  type StepCompetitor,
  type StepListing,
  type WorkedPage,
} from "./next-steps";
import { placeInAnswer, providersBefore } from "./place";
import {
  countSources,
  listKey,
  type OwnRules,
  readableAddress,
  type SiteCount,
  type SourceNumbering,
  sourcesForPage,
  type SourceView,
} from "./sources";
import { rate } from "./stats";
import { sourceNumberingOf } from "./stored";
import {
  countedText,
  enginesSentence,
  focusLine,
  type KindCount,
  likelyRange,
  originText,
  questionsNote,
  rangeSentence,
  rankSentence,
  shareLines,
  shareSentence,
  VERDICT_LABELS,
  VERDICT_LEGEND,
  VERDICT_LEGEND_GENERAL,
  verdictBasis,
  verdictFor,
  verdictIntro,
  verdictLevel,
  type Verdict,
} from "./verdict";

export type { QuestionKind, SiteCount, SourceView };

export type CheckStatus = "queued" | "running" | "done" | "failed";
export type ProgressStage = "starting" | "questions" | "answers" | "done";

export interface Progress {
  stage: ProgressStage;
  done: number;
  total: number;
  /** The questions, as soon as they are written. */
  questions?: string[];
  /** Answers in per AI while the AIs are asked. */
  engines?: Partial<Record<Engine, { done: number; total: number }>>;
}

export interface EngineRow {
  engine: Engine;
  label: string;
  mentioned: Rate;
  cited: Rate;
  medianPosition: number | null;
  /** How many of the same number of answers would likely name the company if these questions were asked again (95 % range, rounded). */
  range: { low: number; high: number };
}

/** Entries beyond the shown ones that have the same count as the last shown one, so a tie is not cut off silently. */
export interface TiedMore {
  count: number;
  /** Up to MAX_TIED_NAMES of them. */
  keys: string[];
  /** How many more beyond `keys`. */
  others: number;
}

export interface AnswerView {
  engine: Engine;
  label: string;
  run: number;
  status: AnswerStatus;
  /** The answer text when the AI answered (status ok), else null. */
  text: string | null;
  mentioned: boolean;
  /** A page of the own website is among the pages listed for this answer. */
  cited: boolean;
  sources: SourceView[];
  /** Providers the AI recommended in this answer, when the core recognised them by name. */
  providers: string[];
  /** The place of the company in this answer when it named it: 1 = named before any other company (place.ts). Null: unknown. */
  place: number | null;
  /**
   * The companies named before the company in this answer, as they are counted in "Also recommended" (the key) with their web
   * address when known. Null when the answer did not name the company or the order is not known.
   */
  ahead: { key: string; domain: string | null }[] | null;
}

/** An AI that named the company for a question, with its place in that answer when known. */
export interface NamedBy {
  label: string;
  place: number | null;
}

/** The other company (or website) recommended most for one question, with ties. */
export interface TopOther {
  /** Names (method "names") or web addresses, up to MAX_TOP_OTHER. */
  keys: string[];
  /** How many more share the same count beyond `keys`. */
  others: number;
  /** Usable answers to the question that recommended each of them. */
  count: number;
  /** Usable answers to the question. */
  counted: number;
}

export interface QuestionView {
  question: string;
  /** "general" (what customers ask first) or "specialty" (a special offer of the website), when the core said so. */
  kind: QuestionKind | null;
  /** The words of the homepage this question was drafted from, when known. */
  evidence: string | null;
  /** Usable answers to this question that named the company, and all usable answers. */
  named: number;
  counted: number;
  /** Usable answers to this question that used the own website (listed a page of it). */
  used: number;
  /** The AIs that named the company for this question, in display order. */
  namedBy: string[];
  /** The same AIs with the place of the company in their answer, when known. */
  places: NamedBy[];
  /** The other company recommended most for this question, null when no other was recommended. */
  topOther: TopOther | null;
  /** Pages of the own website (not the homepage) that the answers naming the company used, with the AIs that used each. */
  namedPages: { name: string; url: string; by: string[] }[];
  answers: AnswerView[];
}

/** A page of another website the AIs used, counted in answers. */
export interface PageCount {
  url: string;
  label: string;
  /** True when `label` is the page title; the page then shows the domain too. */
  titled: boolean;
  domain: string;
  count: number;
}

export interface CompetitorView {
  /** Name (method "names") or web address (method "domains"). */
  key: string;
  count: number;
  /** The web address of a competitor counted by name, when known. */
  domain: string | null;
}

export interface ResultView {
  country: string;
  countryName: string;
  language: string;
  languageName: string;
  /** Set when the questions are not in English: "Questions in German." */
  languageNote: string | null;
  questions: string[];
  brandTerms: string[];
  /** "An answer counts as naming you if it says “Linear” or linear.app" */
  counted: string;
  overall: { mentioned: Rate; cited: Rate };
  /** Likely count for all answers together if these questions were asked again, e.g. 4 to 12 of 16. */
  overallRange: { low: number; high: number };
  /**
   * Under the count the rating comes from (the general questions when their kinds are known): "Asked again, the same questions
   * would likely give 0 to 4 of 12. So this could also read "Not named" or "Sometimes named"."
   */
  rangeLine: string | null;
  /** The count of the general questions alone, when the rating comes from them: "Named in 1 of 12 answers (3 questions, …)." */
  generalLine: string | null;
  /** The count of all answers: "Named in 4 of 16 answers (4 questions, each asked to 4 AIs). Your specialty: 3 of 4." */
  allLine: string;
  /** "These 4 questions come from your homepage. Other questions about your business could give other numbers." */
  questionsNote: string;
  /** Where the number of answers comes from: "4 questions, each asked to 4 AIs" */
  origin: string;
  /** From the general questions when the kinds of the questions are known, else from all answers. */
  verdict: Verdict;
  /** "general": the verdict counts the general questions only. "all": every answer. */
  verdictBasis: "general" | "all";
  /** "General questions: named in 0 of 12 answers. Your specialty: 4 of 4." */
  kindsLine: string | null;
  /** The counts per kind of question behind the verdict, when it comes from the general questions. */
  kinds: { general: KindCount; specialty: KindCount | null } | null;
  /** The text for sharing (page description): the verdict and the counts, without a contradiction. */
  shareText: string;
  /** The two lines of the share image: the verdict and the counts behind it. */
  shareLines: { headline: string; detail: string };
  /** The name of the checked company as the page uses it ("Typeform"), for the note on the example page. */
  brandName: string;
  /** "All 4 times you were named, it was for one question: …" when the kinds are not known. */
  focusLine: string | null;
  /** "Often = in half or more of the answers. …" */
  verdictLegend: string;
  /**
   * Right under the rating, before the numbers: what the general questions are (with one as an example) and where the level
   * stands among the four ("Sometimes" is the third of four levels). Null without usable answers.
   */
  verdictIntro: string | null;
  /** Rank among all companies named, with ties: "4 companies were named more often than you, … 3 were named as often as you …" */
  rank: string | null;
  engines: EngineRow[];
  /** True when the ranges of all AIs overlap: the AIs do not clearly differ. */
  enginesAlike: boolean;
  /** The sentence under "By AI": who named the company most, who never, and whether the differences could be chance. */
  enginesNote: string | null;
  /** Usable answers per AI (the largest count), for the one sentence about how much the numbers can move. */
  answersPerEngine: number;
  competitorMethod: CompetitorMethod;
  /** "Also recommended" (by name) or "Websites also named" (by web address only). */
  competitorsTitle: string;
  /** Top 5 */
  competitors: CompetitorView[];
  /** Further competitors with the same count as the fifth. */
  competitorsMore: TiedMore | null;
  /** Usable answers whose listed pages include the own website, of all usable answers. */
  ownUsed: { hits: number; total: number };
  /** "Every answer that named you had used your website." or "In 3 of 4 answers that named you, …" */
  ownUse: string | null;
  /** Top 5 directories, review sites and platforms the AIs used, counted from the pages listed under the answers. */
  directories: SiteCount[];
  directoriesMore: TiedMore | null;
  /** Top 5 websites of other companies the AIs used, counted the same way. */
  companies: SiteCount[];
  companiesMore: TiedMore | null;
  /** The pages of other websites the AIs used in 2 answers or more, most used first, at most 5. */
  pages: PageCount[];
  /** Further pages used as often as the fifth: their short addresses (up to 10) and how many more. */
  pagesMore: TiedMore | null;
  nextSteps: NextStep[];
  stoppedByBudget: boolean;
  /** "ChatGPT (GPT-6 Luna), Claude (Sonnet 5.5), …" */
  modelsText: string;
  answers: QuestionView[];
}

export interface CheckView {
  id: string;
  domain: string;
  status: CheckStatus;
  fake: boolean;
  createdAt: string;
  finishedAt: string | null;
  /** From when a new check of this website (and market) is possible. */
  nextCheckFrom: string;
  /** For a failed check: from when the website can be checked again (a failed check is shown instead for 24 hours). */
  retryFrom: string | null;
  progress: Progress | null;
  error: { code: string; message: string } | null;
  result: ResultView | null;
}

export interface CheckRow {
  id: string;
  domain: string;
  status: CheckStatus;
  input: { fake?: boolean; country?: string | null } | null;
  result: CheckResult | null;
  progress: Progress | null;
  error: string | null;
  created_at: Date | string;
  finished_at: Date | string | null;
}

export const ERROR_MESSAGES: Record<string, string> = {
  timeout: "The check took too long and was stopped. Please try again later.",
  engine_error: "The AIs could not be asked right now. Please try again later.",
  not_configured: "Checks are not available right now. Please try again later.",
  // Not "the homepage needs to say what the business offers": the drafts of well-known homepages that say it plainly failed
  // too (round 9). The checks of the questions, or the drafting call, are the usual cause.
  questions_failed:
    "We could not write enough questions about this website this time. Each question may only use words from its homepage and must not name a brand, and too few passed these checks, or the AI that writes them gave no usable answer. This says nothing about the website itself.",
  page_unreadable:
    "We could not read the homepage of this website, or it has almost no text. Some websites turn automated visitors away. We only write questions about what the homepage says the business offers.",
};

const iso = (value: Date | string | null): string | null =>
  value === null ? null : value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const engineIndex = (e: Engine) => {
  const i = ENGINES.indexOf(e);
  return i < 0 ? ENGINES.length : i;
};

/** The questions in the order asked (then any further ones the answers have), with the answers of each in display order. */
function questionOrder(result: CheckResult): string[] {
  const order = [...result.input.questions];
  for (const a of result.answers) if (!order.includes(a.question)) order.push(a.question);
  return order;
}

/** The answers as the method counted them: with "names", an answer without a stored list was read and had none. */
function withProviders(answer: Answer, method: CompetitorMethod): Answer {
  if (method !== "names") {
    const { providers: _providers, ...rest } = answer as Answer & { providers?: unknown };
    return rest as Answer;
  }
  return { ...answer, providers: providersOf(answer) };
}

/** The median of the known places, rounded down to a whole place; null without any. */
function medianPlace(places: readonly number[]): number | null {
  if (places.length === 0) return null;
  const sorted = [...places].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
}

/** Tied companies written out by name on the card of a question; beyond this "and N others". */
const MAX_TOP_OTHER = 6;

/**
 * How the companies of one question are counted, so the card of a question counts like "Also recommended": by the key the core
 * gave every provider (Provider.key, round 7) when it gave one to all of them, else as before with the core's summary of the
 * answers to the question. `known` are the competitors of the whole check (own company left out), in their order.
 */
interface Counting {
  method: CompetitorMethod;
  keyed: boolean;
  known: Map<string, { index: number; domain: string | null }>;
}

/** Every provider of every usable answer has a key, and there is at least one provider. */
function allKeyed(result: CheckResult): boolean {
  let any = false;
  for (const answer of result.answers) {
    if (answer.status !== "ok") continue;
    for (const p of providersOf(answer)) {
      if (!p.key) return false;
      any = true;
    }
  }
  return any;
}

/**
 * The other companies recommended for one question, most often first, each answer counting a company once, the own company left
 * out. With keys: counted under the same keys as "Also recommended", ties in its order. Without: the core's summary of these
 * answers, as before.
 */
function othersFor(answers: readonly Answer[], counting: Counting, own: OwnRules): { key: string; count: number; domain: string | null }[] {
  const ok = answers.filter((a) => a.status === "ok");
  if (ok.length === 0) return [];
  if (counting.method === "names" && counting.keyed) {
    const counts = new Map<string, number>();
    for (const answer of ok) {
      const keys = new Set(providersOf(answer).flatMap((p) => (p.key && counting.known.has(p.key) ? [p.key] : [])));
      for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([key, count]) => ({ key, count, domain: counting.known.get(key)!.domain, index: counting.known.get(key)!.index }))
      .sort((x, y) => y.count - x.count || x.index - y.index)
      .map(({ key, count, domain }) => ({ key, count, domain }));
  }
  return summarize(ok.map((a) => withProviders(a, counting.method)))
    .competitors.map((c) => ({ key: c.key, count: c.count, domain: rankedDomain(c) }))
    .filter((c) => !isOwn(c.key, own) && !(c.domain && isOwn(c.domain, own)));
}

function topOtherOf(answers: readonly Answer[], counting: Counting, own: OwnRules): TopOther | null {
  const ok = answers.filter((a) => a.status === "ok");
  const ranked = othersFor(ok, counting, own);
  const first = ranked[0];
  if (!first || first.count <= 0) return null;
  const tied = ranked.filter((c) => c.count === first.count);
  const keys = tied.slice(0, MAX_TOP_OTHER).map((c) => (counting.method === "domains" ? readableHost(c.key) : c.key));
  return { keys, others: tied.length - keys.length, count: first.count, counted: ok.length };
}

/**
 * The key a provider is counted under: its own key with keys, else the competitor of the whole check with the same name or web
 * address, else its name. Null for a provider the check does not count as a competitor (with keys).
 */
function groupOf(p: ProviderMention, counting: Counting, competitors: readonly CompetitorView[]): { key: string; domain: string | null } | null {
  if (counting.keyed) {
    if (!p.key || !counting.known.has(p.key)) return null;
    return { key: p.key, domain: counting.known.get(p.key)!.domain ?? (p.domain ? siteOf(p.domain) : null) };
  }
  const name = nameKey(p.name);
  const site = p.domain ? siteOf(p.domain) : null;
  const match = competitors.find(
    (c) => (name !== "" && nameKey(c.key) === name) || (site !== null && c.domain !== null && siteOf(c.domain) === site),
  );
  return match ? { key: match.key, domain: match.domain } : { key: p.name, domain: site };
}

/** Pages of the own website (not the homepage) that the answers naming the company used, in the order they first appear. */
function namedPagesOf(
  answers: readonly AnswerView[],
  own: OwnRules,
  brandTerms: readonly string[],
  domain: string,
): { name: string; url: string; by: string[] }[] {
  const pages = new Map<string, { name: string; url: string; by: string[] }>();
  for (const answer of answers) {
    if (answer.status !== "ok" || !answer.mentioned) continue;
    for (const source of answer.sources) {
      if (!isOwn(source.url, own) || isHomepage(source.url)) continue;
      const key = listKey(source.url);
      const page = pages.get(key) ?? { name: ownPageName(source, brandTerms, domain), url: source.url, by: [] };
      if (!page.by.includes(answer.label)) page.by.push(answer.label);
      pages.set(key, page);
    }
  }
  return [...pages.values()];
}

function toAnswers(
  result: CheckResult,
  kinds: readonly QuestionKind[] | null,
  own: OwnRules,
  context: {
    numbering: SourceNumbering;
    method: CompetitorMethod;
    matcher: RegExp | null;
    evidence?: readonly string[] | null;
    counting: Counting;
    competitors: readonly CompetitorView[];
    brandTerms: readonly string[];
    domain: string;
  },
): QuestionView[] {
  return questionOrder(result)
    .map((question, index) => {
      const raw = result.answers.filter((a) => a.question === question);
      const answers: AnswerView[] = [...raw]
        .sort((a, b) => engineIndex(a.engine) - engineIndex(b.engine) || a.run - b.run)
        .map((a) => {
          const sources = sourcesForPage(a.sources, { numbering: context.numbering, engine: a.engine, text: a.text }).map((source) =>
            isOwn(source.url, own) ? { ...source, own: true } : source,
          );
          const ok = a.status === "ok";
          const counted = withProviders(a, context.method);
          const list = providersOf(a);
          const before = context.method === "names" ? providersBefore(counted, context.matcher) : null;
          const ahead =
            before === null
              ? null
              : [
                  ...new Map(
                    before.flatMap((i) => {
                      const group = list[i] ? groupOf(list[i]!, context.counting, context.competitors) : null;
                      return group ? [[group.key, group] as const] : [];
                    }),
                  ).values(),
                ];
          return {
            engine: a.engine,
            label: ENGINE_NAMES[a.engine] ?? a.engine,
            run: a.run,
            status: a.status,
            text: ok && typeof a.text === "string" && a.text.trim() !== "" ? a.text : null,
            mentioned: ok && a.mentioned,
            // From the listed pages, so the mark and the counts on the page agree with what the page shows
            cited: ok && sources.some((s) => isOwn(s.url, own)),
            sources,
            providers: list.map((p) => p.name),
            place: placeInAnswer(counted, context.matcher),
            ahead,
          };
        });
      const counted = answers.filter((a) => a.status === "ok");
      const namedBy = [...new Set(counted.filter((a) => a.mentioned).map((a) => a.label))];
      const places = namedBy.map((label) => ({
        label,
        place: medianPlace(
          counted.filter((a) => a.mentioned && a.label === label && a.place !== null).map((a) => a.place as number),
        ),
      }));
      return {
        question,
        kind: kinds?.[index] ?? null,
        evidence: context.evidence?.[index] ?? null,
        named: counted.filter((a) => a.mentioned).length,
        counted: counted.length,
        used: counted.filter((a) => a.cited).length,
        namedBy,
        places,
        topOther: topOtherOf(raw, context.counting, own),
        namedPages: namedPagesOf(counted, own, context.brandTerms, context.domain),
        answers,
      };
    })
    .filter((q) => q.answers.length > 0 || result.input.questions.includes(q.question));
}

const SHOWN = 5;
const MAX_TIED_NAMES = 10;

/** The first SHOWN entries, and those after them that are tied with the last shown one. */
function topWithTies<T extends { key: string; count: number }>(list: readonly T[]): { shown: T[]; more: TiedMore | null } {
  const shown = list.slice(0, SHOWN);
  const last = shown[shown.length - 1];
  const tied = last ? list.slice(SHOWN).filter((entry) => entry.count === last.count) : [];
  if (tied.length === 0) return { shown, more: null };
  const keys = tied.slice(0, MAX_TIED_NAMES).map((entry) => entry.key);
  return { shown, more: { count: last!.count, keys, others: tied.length - keys.length } };
}

/** Brand words to look for in the address or title of a directory page: the brand terms and the name part of the domain. */
function brandTokens(brandTerms: readonly string[], domain: string): { words: string[]; slugs: string[] } {
  const words = [...new Set(brandTerms.map((t) => t.trim()).filter((t) => t.length >= 3))];
  const label = siteOf(domain).split(".")[0] ?? "";
  const slugs = new Set<string>();
  for (const value of [label, ...words]) {
    const lower = value.toLowerCase();
    for (const slug of [lower.replace(/\s+/g, "-"), lower.replace(/[\s-]+/g, "")]) if (slug.length >= 4) slugs.add(slug);
  }
  return { words, slugs: [...slugs] };
}

function decoded(url: string): string {
  try {
    return decodeURIComponent(url).toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

/** Does a page show the brand: in its address, or as a whole word in its title. */
function showsBrand(source: SourceView, tokens: { words: string[]; slugs: string[] }): boolean {
  const address = decoded(source.url);
  if (tokens.slugs.some((slug) => address.includes(slug))) return true;
  return source.titled && tokens.words.length > 0 && termInText(source.label, tokens.words);
}

/** Usable answers to each question (in the order of `questions`) that named this competitor. */
function competitorPerQuestion(
  result: CheckResult,
  questions: readonly QuestionView[],
  competitor: CompetitorView,
  counting: Counting,
): number[] {
  const { method } = counting;
  const key = nameKey(competitor.key);
  const site = competitor.domain ? siteOf(competitor.domain) : method === "domains" ? siteOf(competitor.key) : null;
  const names = (answer: Answer) =>
    method === "names" && counting.keyed
      ? providersOf(answer).some((p) => p.key === competitor.key)
      : method === "names"
      ? providersOf(answer).some((p) => {
          const k = nameKey(p.name);
          if (site !== null && p.domain !== undefined && siteOf(p.domain) === site) return true;
          return key !== "" && (k === key || (key.length >= 4 && k.includes(key)));
        })
      : site !== null && answer.providerDomains.some((d) => siteOf(d) === site);
  return questions.map((q) => result.answers.filter((a) => a.question === q.question && a.status === "ok" && names(a)).length);
}

/** The page of a website the AIs used in the most answers (each answer counts a page once). */
function topPageOf(questions: readonly QuestionView[], site: string): { url: string; label: string; count: number } | null {
  let top: { url: string; label: string; count: number } | null = null;
  for (const page of pagesOf(questions, site)) if (!top || page.count > top.count) top = { url: page.url, label: page.label, count: page.count };
  return top;
}

/**
 * Every page of a website the AIs used (each answer counts a page once), most used first, with the count per question. `name`
 * gives the name of a page as people know it (its title without the company name), when the caller knows the company.
 */
function pagesOf(
  questions: readonly QuestionView[],
  site: string,
  name: (source: SourceView) => string = (source) => source.label,
): CompetitorPage[] {
  const pages = new Map<string, CompetitorPage & { perQuestion: number[] }>();
  questions.forEach((q, index) => {
    for (const answer of q.answers) {
      if (answer.status !== "ok") continue;
      const seen = new Set<string>();
      for (const source of answer.sources) {
        if (source.site !== site) continue;
        const key = listKey(source.url);
        if (seen.has(key)) continue;
        seen.add(key);
        const page = pages.get(key) ?? {
          url: source.url,
          label: name(source),
          count: 0,
          perQuestion: questions.map(() => 0),
          home: isHomepage(source.url),
        };
        page.count += 1;
        page.perQuestion[index]! += 1;
        pages.set(key, page);
      }
    }
  });
  return [...pages.values()].sort((a, b) => b.count - a.count);
}

const MAX_PAGES = 5;
/** Tied pages written out after the list; beyond this "and N more". */
const MAX_TIED_PAGES = 5;

/** The pages of other websites the AIs used in 2 answers or more (each answer counts a page once), most used first, with ties. */
function pagesUsedMost(questions: readonly QuestionView[], own: OwnRules): { shown: PageCount[]; more: TiedMore | null } {
  const pages = new Map<string, PageCount>();
  for (const q of questions) {
    for (const answer of q.answers) {
      if (answer.status !== "ok") continue;
      const seen = new Set<string>();
      for (const source of answer.sources) {
        if (isOwn(source.url, own)) continue;
        const key = listKey(source.url);
        if (seen.has(key)) continue;
        seen.add(key);
        const page = pages.get(key) ?? { url: source.url, label: source.label, titled: source.titled, domain: source.domain, count: 0 };
        page.count += 1;
        pages.set(key, page);
      }
    }
  }
  const ranked = [...pages.values()]
    .filter((p) => p.count >= 2)
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));
  const shown = ranked.slice(0, MAX_PAGES);
  const last = shown[shown.length - 1];
  const tied = last ? ranked.slice(MAX_PAGES).filter((p) => p.count === last.count) : [];
  if (!last || tied.length === 0) return { shown, more: null };
  const keys = tied.slice(0, MAX_TIED_PAGES).map((p) => readableAddress(p.url));
  return { shown, more: { count: last.count, keys, others: tied.length - keys.length } };
}

/** The homepage of a website, also as /index.html, /home or a language root like /de. */
export function isHomepage(url: string): boolean {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return false;
  }
  const clean = path.replace(/\/+$/, "");
  return clean === "" || /^\/(?:index\.[a-z]+|home|start|startseite|accueil|[a-z]{2}(?:-[a-z]{2})?)$/i.test(clean);
}

/** Separators between the parts of a page title: "Beds | Brand", "Beds - Brand" (and the long dashes, dots and arrows). */
const TITLE_PARTS = /\s+[|\-\u2013\u2014\u00b7\u2022\u00bb]\s+/;

/**
 * The name of an own page as people know it: its title without the name of the website ("BETTEN" of "BETTEN - talmatters
 * Webseite!"), or its address when the title is only the name of the website.
 */
export function ownPageName(source: Pick<SourceView, "url" | "label" | "titled">, brandTerms: readonly string[], domain: string): string {
  if (source.titled) {
    const site = siteOf(domain).toLowerCase();
    const label = site.split(".")[0] ?? site;
    const brands = brandTerms.map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 3);
    const brandish = (part: string) => {
      const lower = part.toLowerCase();
      return lower.includes(site) || (label.length >= 3 && lower.includes(label)) || brands.some((b) => lower.includes(b));
    };
    const rest = source.label
      .split(TITLE_PARTS)
      .map((part) => part.trim())
      .filter((part) => part !== "" && part !== "..." && !brandish(part));
    const name = rest[0];
    if (name) return name.length > 60 ? `${name.slice(0, 57)}...` : name;
  }
  return readableAddress(source.url);
}

/**
 * A page of the own website (not the homepage) that the answers naming the company used in 2 answers or more, and that named
 * it in more than half of the answers that used it: the page with the most such answers. Null when there is none.
 */
export function workedPageOf(questions: readonly QuestionView[], own: OwnRules, brandTerms: readonly string[], domain: string): WorkedPage | null {
  type Tally = { source: SourceView; used: number; named: number; first: number; perQuestion: Map<number, number>; questions: Set<number> };
  const pages = new Map<string, Tally>();
  questions.forEach((q, index) => {
    for (const answer of q.answers) {
      if (answer.status !== "ok") continue;
      const seen = new Set<string>();
      for (const source of answer.sources) {
        if (!isOwn(source.url, own) || isHomepage(source.url)) continue;
        const key = listKey(source.url);
        if (seen.has(key)) continue;
        seen.add(key);
        const tally = pages.get(key) ?? { source, used: 0, named: 0, first: 0, perQuestion: new Map(), questions: new Set() };
        tally.used += 1;
        tally.questions.add(index);
        if (answer.mentioned) {
          tally.named += 1;
          if (answer.place === 1) tally.first += 1;
          tally.perQuestion.set(index, (tally.perQuestion.get(index) ?? 0) + 1);
        }
        pages.set(key, tally);
      }
    }
  });
  let best: Tally | null = null;
  for (const tally of pages.values()) {
    if (tally.named < 2 || tally.named * 2 <= tally.used) continue;
    if (!best || tally.named > best.named || (tally.named === best.named && tally.used < best.used)) best = tally;
  }
  if (!best) return null;
  let question = -1;
  for (const [index, n] of best.perQuestion) if (question < 0 || n > (best.perQuestion.get(question) ?? 0)) question = index;
  return {
    name: ownPageName(best.source, brandTerms, domain),
    url: best.source.url,
    used: best.used,
    named: best.named,
    first: best.first,
    question,
    questions: best.questions.size,
  };
}

/** "Every answer that named you had used your website." and its variants, from the counts on the page. */
export function ownUseSentence(named: number, used: number): string | null {
  if (named <= 0) return null;
  if (used >= named) return named === 1 ? "The answer that named you had used your website." : "Every answer that named you had used your website.";
  if (used <= 0) return named === 1 ? "The answer that named you had not used your website." : "None of the answers that named you had used your website.";
  return `In ${used} of ${named} answers that named you, the AI had used your website.`;
}

/** The AIs do not clearly differ when every two of their ranges overlap. */
export function enginesAlike(engines: readonly { mentioned: Rate }[]): boolean {
  const measured = engines.filter((e) => e.mentioned.total > 0);
  if (measured.length < 2) return false;
  const highestLow = Math.max(...measured.map((e) => e.mentioned.ci95[0]));
  const lowestHigh = Math.min(...measured.map((e) => e.mentioned.ci95[1]));
  return highestLow <= lowestHigh;
}

/** Pages listed per company named before the own company, at most this many. */
const MAX_AHEAD_PAGES = 2;

/**
 * For one question: in how many of the answers that named the company its place is known and how many named it first, and the
 * companies named before it there (each answer counts a company once), with the pages of their websites those answers used.
 */
function aheadOf(q: QuestionView): { places: { known: number; first: number }; ahead: AheadCompany[] } {
  let known = 0;
  let first = 0;
  const companies = new Map<string, { key: string; count: number; pages: Map<string, { url: string; label: string; count: number }> }>();
  for (const answer of q.answers) {
    if (answer.status !== "ok" || !answer.mentioned || answer.place === null || answer.ahead === null) continue;
    known += 1;
    if (answer.place === 1) first += 1;
    for (const company of answer.ahead) {
      const entry = companies.get(company.key) ?? { key: company.key, count: 0, pages: new Map() };
      entry.count += 1;
      const site = company.domain ? siteOf(company.domain) : null;
      const seen = new Set<string>();
      for (const source of answer.sources) {
        if (site === null || source.site !== site) continue;
        const key = listKey(source.url);
        if (seen.has(key)) continue;
        seen.add(key);
        const page = entry.pages.get(key) ?? { url: source.url, label: readableAddress(source.url), count: 0 };
        page.count += 1;
        entry.pages.set(key, page);
      }
      companies.set(company.key, entry);
    }
  }
  const ahead = [...companies.values()]
    .sort((a, b) => b.count - a.count)
    .map((c) => ({
      key: c.key,
      count: c.count,
      pages: [...c.pages.values()].sort((a, b) => b.count - a.count).slice(0, MAX_AHEAD_PAGES),
    }));
  return { places: { known, first }, ahead };
}

/**
 * The specialty by name, with its count and how it would read on its own (round 8): "Your specialty (Balkenbetten): named in 2
 * of 4 answers. On its own that would read "Often named"." The name comes from what its question asks for; without one for
 * every specialty question, the line says "questions about your specialty".
 */
export function specialtyLine(
  questions: readonly Pick<QuestionView, "question" | "kind">[],
  count: { named: number; counted: number },
  verdict: Verdict,
): string {
  const names = questions.filter((q) => q.kind === "specialty").map((q) => specialtyName(q.question));
  const known = names.length > 0 && names.every((n): n is string => n !== null) ? [...new Set(names as string[])] : null;
  const label = !known
    ? "Questions about your specialty"
    : known.length === 1
      ? `Your specialty (${known[0]})`
      : `Your specialties (${joinList(known.map((n) => `"${n}"`))})`;
  const level = verdictLevel(rate(count.named, count.counted));
  const alone =
    level !== verdict.level && level !== "unknown" && verdict.level !== "unknown"
      ? ` On ${known && known.length > 1 ? "their" : "its"} own that would read "${VERDICT_LABELS[level]}".`
      : "";
  return `${label}: named in ${count.named} of ${count.counted === 1 ? "1 answer" : `${count.counted} answers`}.${alone}`;
}

export function toResultView(domain: string, result: CheckResult): ResultView {
  const { summary } = result;
  const own = ownRules(domain);
  const step = questionsStepOf(result);
  const method = competitorMethodOf(summary);
  const brandTerms = result.input.brandTerms ?? [];
  const allCompetitors: CompetitorView[] = summary.competitors
    .map((c) => ({ key: c.key, count: c.count, domain: rankedDomain(c) }))
    .filter((c) => !isOwn(c.key, own) && !(c.domain && isOwn(c.domain, own)));
  const counting: Counting = {
    method,
    keyed: method === "names" && allKeyed(result),
    known: new Map(allCompetitors.map((c, index) => [c.key, { index, domain: c.domain }])),
  };
  const answers = toAnswers(result, step.kinds, own, {
    numbering: sourceNumberingOf(result),
    method,
    matcher: brandMatcher(brandTerms, domain),
    evidence: step.evidence,
    counting,
    competitors: allCompetitors,
    brandTerms,
    domain,
  });
  const okAnswers = answers.flatMap((q) => q.answers).filter((a) => a.status === "ok");
  const engines: EngineRow[] = ENGINES.flatMap((engine) => {
    const row = summary.perEngine.find((e) => e.engine === engine);
    if (!row) return [];
    const mine = okAnswers.filter((a) => a.engine === engine);
    return [
      {
        engine,
        label: ENGINE_NAMES[engine],
        mentioned: row.mentioned,
        // Counted from the pages the page lists, like the badge "Used your website"
        cited: rate(mine.filter((a) => a.cited).length, mine.length),
        medianPosition: row.medianPosition,
        range: likelyRange(row.mentioned),
      },
    ];
  });
  const competitors = topWithTies(allCompetitors);
  const competitorSites = new Set(
    allCompetitors.flatMap((c) => (c.domain ? [siteOf(c.domain)] : method === "domains" ? [siteOf(c.key)] : [])),
  );
  const counts = countSources(okAnswers, own, competitorSites);
  const directories = topWithTies(counts.directories);
  const companies = topWithTies(counts.companies);
  const questions = result.input.questions;
  const language = result.input.language;
  const tier = result.input.tier === "deep" ? "deep" : "cheap";
  const presentEngines = engines.length > 0 ? engines.map((e) => e.engine) : ENGINES;
  const { mentioned } = summary.overall;
  const engineCount = result.input.engines?.length || presentEngines.length;
  const basis = verdictBasis(answers, mentioned);
  const verdict = verdictFor(basis.rate, { general: basis.byKind });
  const brandName = brandTerms.find((t) => t.trim() !== "")?.trim() ?? readableHost(domain);
  const engineNames = joinList(presentEngines.map((e) => ENGINE_NAMES[e]));
  const named = okAnswers.filter((a) => a.mentioned).length;
  const namedAndUsed = { named, used: okAnswers.filter((a) => a.mentioned && a.cited).length };
  const ownUsed = { hits: counts.own, total: okAnswers.length };

  // What the next steps need beyond the counts: the directories with whether the brand shows there, and the competitor named most
  const tokens = brandTokens(brandTerms, domain);
  const allSources = okAnswers.flatMap((a) => a.sources);
  const listings: StepListing[] = counts.directories
    .filter((d) => isListingSite(d.key))
    .map((d) => ({
      site: d.key,
      label: d.label,
      count: d.count,
      brandListed: allSources.some((s) => s.site === d.key && showsBrand(s, tokens)),
      uses: answers.flatMap((q, qi) =>
        q.answers
          .filter((a) => a.status === "ok" && a.sources.some((s) => s.site === d.key))
          .map((a) => ({ answer: `${qi}-${a.engine}-${a.run}`, engine: a.engine })),
      ),
    }));
  const stepCompetitors: StepCompetitor[] = allCompetitors.slice(0, 5).map((c, i) => {
    const site = c.domain ? siteOf(c.domain) : method === "domains" ? siteOf(c.key) : null;
    return {
      ...c,
      topPage: i === 0 && site ? topPageOf(answers, site) : null,
      // Its pages by name without the company name ("Massivholzmöbel"), so the step can find the one about a weak topic
      pages: site ? pagesOf(answers, site, (source) => ownPageName(source, [c.key], site)) : [],
      perQuestion: i === 0 ? competitorPerQuestion(result, answers, c, counting) : undefined,
    };
  });
  // Whom the AIs recommended for one question, most often first, counted like "Also recommended" and "By question"
  const recommended = (q: QuestionView) =>
    othersFor(
      result.answers.filter((a) => a.question === q.question),
      counting,
      own,
    ).map((c) => (method === "domains" ? readableHost(c.key) : c.key));
  const pages = pagesUsedMost(answers, own);

  return {
    country: result.input.country,
    countryName: countryName(result.input.country),
    language,
    languageName: languageName(language),
    languageNote: language.toLowerCase().startsWith("en") ? null : `Questions in ${languageName(language)}.`,
    questions,
    brandTerms,
    counted: countedText(brandTerms, domain),
    overall: { mentioned, cited: rate(ownUsed.hits, ownUsed.total) },
    overallRange: likelyRange(mentioned),
    rangeLine: rangeSentence(basis.rate),
    generalLine: basis.kinds
      ? `Named in ${basis.kinds.general.named} of ${basis.kinds.general.counted} answers (${originText(
          answers.filter((q) => q.kind === "general").length,
          engineCount,
          result.input.runs ?? 1,
        )}).`
      : null,
    allLine: `Named in ${mentioned.hits} of ${mentioned.total} answers (${originText(questions.length, engineCount, result.input.runs ?? 1)}).${
      basis.kinds?.specialty ? ` ${specialtyLine(answers, basis.kinds.specialty, verdict)}` : ""
    }`,
    questionsNote: questionsNote(questions.length, answers.some((q) => q.evidence !== null)),
    origin: originText(questions.length, engineCount, result.input.runs ?? 1),
    verdict,
    verdictBasis: basis.byKind ? "general" : "all",
    kindsLine: basis.kindsLine,
    kinds: basis.kinds,
    shareText: shareSentence({ domain: readableHost(domain), verdict, overall: mentioned, kinds: basis.kinds, engines: engineNames }),
    shareLines: shareLines({ verdict, overall: mentioned, kinds: basis.kinds }),
    brandName,
    focusLine: basis.kindsLine ? null : focusLine(answers),
    verdictLegend: basis.byKind ? VERDICT_LEGEND_GENERAL : VERDICT_LEGEND,
    verdictIntro: verdictIntro(verdict.level, {
      general: basis.byKind,
      example: answers.find((q) => q.kind === "general" && q.counted > 0)?.question ?? null,
    }),
    rank: rankSentence(mentioned.hits, allCompetitors, mentioned.total, method),
    engines,
    enginesAlike: enginesAlike(engines),
    enginesNote: enginesSentence(engines),
    answersPerEngine: Math.max(0, ...engines.map((e) => e.mentioned.total)),
    competitorMethod: method,
    competitorsTitle: method === "names" ? "Also recommended" : "Websites also named",
    competitors: competitors.shown,
    competitorsMore: competitors.more,
    ownUsed,
    ownUse: ownUseSentence(namedAndUsed.named, namedAndUsed.used),
    directories: directories.shown,
    directoriesMore: directories.more,
    companies: companies.shown,
    companiesMore: companies.more,
    pages: pages.shown,
    pagesMore: pages.more,
    nextSteps: nextSteps({
      domain,
      language,
      brand: brandTerms.find((t) => t.trim() !== "") ?? readableHost(domain),
      questions: answers.map((q) => ({
        question: q.question,
        evidence: q.evidence,
        named: q.named,
        counted: q.counted,
        kind: q.kind,
        recommended: recommended(q),
        top: q.topOther,
        used: q.used,
        namedPages: q.namedPages.map(({ name, url, by }) => ({ name, url, by })),
        ...aheadOf(q),
      })),
      overall: { mentioned, cited: rate(ownUsed.hits, ownUsed.total) },
      strong: verdict.level === "often",
      engines,
      competitors: stepCompetitors,
      listings,
      namedAndUsed,
      city: step.city,
      site: step.site,
      misspelledDomains: misspelledOf(summary),
      workedPage: workedPageOf(answers, own, brandTerms, domain),
    }),
    stoppedByBudget: result.stoppedByBudget,
    modelsText: modelsText(tier, presentEngines),
    answers,
  };
}

export function toCheckView(row: CheckRow): CheckView {
  return {
    id: row.id,
    domain: row.domain,
    status: row.status,
    fake: row.input?.fake === true,
    createdAt: iso(row.created_at)!,
    finishedAt: iso(row.finished_at),
    nextCheckFrom: nextCheckFrom(row.created_at).toISOString(),
    retryFrom: row.status === "failed" ? retryFrom(row.created_at).toISOString() : null,
    progress: row.progress,
    error:
      row.status === "failed"
        ? { code: row.error ?? "engine_error", message: ERROR_MESSAGES[row.error ?? ""] ?? ERROR_MESSAGES.engine_error! }
        : null,
    result: row.status === "done" && row.result ? toResultView(row.domain, row.result) : null,
  };
}
