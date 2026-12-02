// FAKE ENGINE: invented example results so the pages and the flow can be built and tested without any AI call.
// Every result is marked (input.fake = true, the page shows "Example data", every answer text says it is an example), costs
// nothing and uses reserved test names (*.test, RFC 2606). Only active with SEENSTAT_FAKE_ENGINE=1, refused in production
// (env.ts engineMode). It also fills the optional fields of a newer core (providers by name, competitorMethod), so the page
// can be built for both. The texts avoid the word "example": the local test domain is example.com, whose name "Example" is
// marked wherever it appears, so a text may contain it only where the answer really names the company.
import {
  type Answer,
  type CheckInput,
  type CheckResult,
  countryFromDomain,
  languageForCountry,
  type QuestionSuggestion,
  type RunOptions,
  type Source,
} from "@seenstat/core";
import type { AnswerWithProviders, ProviderMention, RankedWithDomain, SummaryWithMethod } from "./core-extra";
import { ENGINES } from "./limits";
import { summarizeAnswers } from "./stats";

const COMPETITORS: { name: string; domain: string; note: string }[] = [
  { name: "Northwind", domain: "northwind.test", note: "clear prices and many good reviews" },
  { name: "Contoso", domain: "contoso.test", note: "a large team and fast replies" },
  // A name with a comma, as real company names have them: the page must not read it as two companies
  { name: "Fabrikam, Design and Build", domain: "fabrikam.test", note: "long experience with small businesses" },
  { name: "Globex", domain: "globex.test", note: "a strong portfolio of recent work" },
  { name: "Initech", domain: "initech.test", note: "flexible packages for every budget" },
  { name: "Umbrella", domain: "umbrella.test", note: "personal advice before every project" },
  { name: "Hooli", domain: "hooli.test", note: "a modern website with all prices online" },
];

const SOURCES: { domain: string; title: string }[] = [
  { domain: "reviews.test", title: "Sample reviews: the best rated providers this year" },
  { domain: "local.test", title: "Sample local directory: providers in your town" },
  { domain: "directory.test", title: "Sample directory: providers near you" },
  { domain: "forum.test", title: "Sample forum: who did you hire and would you again?" },
  { domain: "news.test", title: "Sample news: how to choose a provider" },
  { domain: "wiki.test", title: "Sample wiki: overview of the field" },
  { domain: "maps.test", title: "Sample maps: providers in your area" },
];

const capitalize = (value: string) => (value ? value[0]!.toUpperCase() + value.slice(1) : value);

/** An invented answer in the shape real answers have: an intro, a numbered list (or a table) with bold names, a closing line. */
function exampleText(
  question: string,
  list: { name: string; domain: string; note: string }[],
  opts: { refs: number; table: boolean; misspelled: string | null },
): string {
  // Perplexity style references "[1]" to the sources, nested emphasis and an escaped star, as real answers have them
  const ref = (i: number) => (opts.refs > 0 ? ` [${(i % opts.refs) + 1}]` : "");
  const body = opts.table
    ? [
        "| Provider | Best for | Website |",
        "|---|---|---|",
        ...list.map((p, i) => `| **${p.name}** | ${p.note} | ${p.domain}${ref(i)} |`),
      ]
    : list.map((p, i) => `${i + 1}. **${p.name}** (${p.domain}): ${p.note}.${ref(i)}`);
  return [
    "Sample answer from the built-in test engine. Not a real AI answer.",
    "",
    `For "${question}" these providers are worth a look:`,
    "",
    ...body,
    "",
    `**Worth a first look: _${list[0]?.name ?? "the first one"}_**`,
    "",
    ...(opts.misspelled ? [`People also mention ${opts.misspelled}, so check the address before you visit.`, ""] : []),
    "\\*Prices change often. Compare their reviews and ask two or three of them for an offer before you decide.",
  ].join("\n");
}

/** The own address written wrongly, the way an AI sometimes does: a hyphen inside the first label. */
function misspell(domain: string): string | null {
  const [label, ...rest] = domain.split(".");
  if (!label || label.length < 5 || rest.length === 0) return null;
  return `${label.slice(0, 3)}-${label.slice(3)}.${rest.join(".")}`;
}

const CITIES: Record<string, string> = { CH: "Bern", DE: "Berlin", AT: "Wien", FR: "Lyon", IT: "Milano", GB: "Leeds" };

/** For markets with German questions (Switzerland, Germany, Austria), so the page can show its language note. */
const QUESTIONS_DE = [
  "Welche Firma in meiner Nähe empfiehlst du für diese Arbeit?",
  "Welche Firma sollte ich dafür beauftragen, und warum?",
  "Welche guten Alternativen gibt es zu den bekanntesten Namen in diesem Bereich?",
  "Wo finde ich eine zuverlässige Firma mit guten Bewertungen?",
];

const QUESTIONS = [
  "Which providers would you recommend for this service near me?",
  "What is the best company to hire for this, and why?",
  "What are good alternatives to the best known names in this field?",
  "Where can I find a reliable provider with good reviews?",
];

const QUESTION_KINDS: ("general" | "specialty")[] = ["general", "general", "general", "specialty"];

/** Small deterministic generator, so the same domain always gives the same example. */
function seeded(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: T[], count: number, random: () => number): T[] {
  const pool = [...items];
  const out: T[] = [];
  while (out.length < count && pool.length) out.push(pool.splice(Math.floor(random() * pool.length), 1)[0]!);
  return out;
}

const sleep = (ms: number) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

export async function fakeSuggestQuestions(
  input: { domain: string; country?: string; language?: string; count?: number },
  options: { delayMs: number },
): Promise<QuestionSuggestion> {
  await sleep(options.delayMs * 2);
  const brand = capitalize(input.domain.split(".")[0] ?? input.domain);
  // Market and language as the core derives them
  const country = input.country ?? countryFromDomain(input.domain);
  const language = input.language ?? languageForCountry(country);
  // A local business outside the US (with its town), one that sells online in the US; every second domain has the
  // default title of a website builder
  const defaultTitle = seeded(`${input.domain}#title`)() < 0.5;
  return {
    brand,
    brandTerms: [brand],
    category: "sample category",
    city: CITIES[country] ?? null,
    country,
    language,
    questions: (language.startsWith("de") ? QUESTIONS_DE : QUESTIONS).slice(0, input.count ?? 4),
    // Three general questions and one about a specialty, as the core marks them (round 4)
    questionKinds: QUESTION_KINDS.slice(0, input.count ?? 4),
    costUsd: 0,
    // robots.txt as the core reads it (round 5): every third domain blocks the search robot of Perplexity. What the homepage
    // says about where the business is (round 7): every second local business shows no street address and no phone number
    site: {
      ...(defaultTitle ? { title: "Home | My Site", defaultTitle: true } : { title: `${brand}: sample category`, defaultTitle: false }),
      blockedBots: seeded(`${input.domain}#robots`)() < 0.34 ? ["PerplexityBot"] : [],
      contact: seeded(`${input.domain}#contact`)() < 0.5 ? { address: false, phone: false, place: true } : { address: true, phone: true, place: true },
    },
  };
}

export async function fakeRunCheck(
  input: CheckInput,
  options: Pick<RunOptions, "onProgress" | "signal"> & { delayMs: number },
): Promise<CheckResult> {
  const startedAt = new Date().toISOString();
  const random = seeded(input.domain);
  const engines = input.engines ?? ENGINES;
  const questions = input.questions ?? QUESTIONS;
  const total = engines.length * questions.length;
  // A different visibility per engine, so the page shows contrast
  const chance = Object.fromEntries(engines.map((e) => [e, 0.1 + random() * 0.7]));
  const competitors = pick(COMPETITORS, 5, random);
  const brand = input.brandTerms?.[0] ?? capitalize(input.domain.split(".")[0] ?? input.domain);
  const own = { name: brand, domain: input.domain, note: "a local team and fair prices" };

  options.onProgress?.({ type: "planned", done: 0, total, costUsd: 0 });
  const answers: Answer[] = [];
  const misspelled = misspell(input.domain);
  const misspelledBy: Answer["engine"][] = [];
  for (const [q, question] of questions.entries()) {
    for (const engine of engines) {
      options.signal?.throwIfAborted();
      await sleep(options.delayMs);
      const mentioned = random() < chance[engine]!;
      // The answers to the specialty (the last question) that name the company always used its website, as in real checks
      const cited = mentioned && (random() < 0.5 || q === questions.length - 1);
      const others = pick(competitors, 2 + Math.floor(random() * 3), random);
      const position = mentioned ? 1 + Math.floor(random() * (others.length + 1)) : null;
      const listed = [...others];
      if (position !== null) listed.splice(position - 1, 0, own);
      const sources: Source[] = pick(SOURCES, 2 + Math.floor(random() * 3), random).map((source, i) => ({
        url: `https://${source.domain}/guide-${i + 1}`,
        domain: source.domain,
        title: source.title,
      }));
      if (cited) sources.unshift({ url: `https://${input.domain}/`, domain: input.domain, title: `${brand}: home page` });
      // For the specialty (the last question) a page of its own, as the page about one topic a real website has
      if (cited && q === questions.length - 1) {
        sources.unshift({ url: `https://${input.domain}/services/`, domain: input.domain, title: `Services | ${brand}` });
      }
      // A page without a title, listed twice, as Gemini does after resolving its redirect links
      if (engine === "gemini") sources.push({ url: `https://maps.test/`, domain: "maps.test", title: "maps.test" }, { url: `https://maps.test/`, domain: "maps.test", title: null });
      // Only Perplexity numbers its sources in the text, as the real core reads them
      if (engine === "perplexity") sources.forEach((source, i) => (source.index = i + 1));
      const spelledWrong = !mentioned && misspelled !== null && engine === "gemini" && misspelledBy.length < 2;
      if (spelledWrong) misspelledBy.push(engine);
      // Each provider with the key it is counted under in summary.competitors (Provider.key, round 7): here its name
      const providers: ProviderMention[] = others.map((p) => ({ name: p.name, domain: p.domain, key: p.name }));
      const answer: AnswerWithProviders = {
        engine,
        model: "fake/example",
        question,
        run: 1,
        status: "ok",
        text: exampleText(question, listed, {
          refs: engine === "perplexity" ? sources.length : 0,
          table: engine === "perplexity" && q === 1,
          misspelled: spelledWrong ? misspelled : null,
        }),
        mentioned,
        cited,
        position,
        providerDomains: listed.map((p) => p.domain),
        sources,
        providers,
        costUsd: 0,
        durationMs: options.delayMs,
      };
      answers.push(answer);
      options.onProgress?.({ type: "answer", done: answers.length, total, costUsd: 0, answer });
    }
  }
  options.onProgress?.({ type: "done", done: total, total, costUsd: 0 });
  // Competitors by name, as a newer core counts them: each provider once per answer, the own brand left out.
  const summary: SummaryWithMethod = summarizeAnswers(answers, input.domain);
  const byName = new Map<string, RankedWithDomain>();
  for (const answer of answers as AnswerWithProviders[]) {
    if (answer.status !== "ok") continue;
    for (const p of new Map((answer.providers ?? []).map((x) => [x.name, x])).values()) {
      const entry = byName.get(p.name) ?? { key: p.name, count: 0, ...(p.domain ? { domain: p.domain } : {}) };
      entry.count += 1;
      byName.set(p.name, entry);
    }
  }
  summary.competitors = [...byName.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  summary.competitorMethod = "names";
  if (misspelled && misspelledBy.length > 0) {
    (summary as SummaryWithMethod & { misspelledDomains?: unknown }).misspelledDomains = [
      { written: misspelled, count: misspelledBy.length, engines: [...new Set(misspelledBy)] },
    ];
  }
  return {
    input: {
      domain: input.domain,
      country: input.country ?? "US",
      language: input.language ?? "en",
      tier: input.tier ?? "cheap",
      runs: input.runs ?? 1,
      brandTerms: input.brandTerms ?? [],
      questions,
      engines,
    },
    answers,
    summary,
    costUsd: 0,
    stoppedByBudget: false,
    startedAt,
    finishedAt: new Date().toISOString(),
  };
}
