// Public contract of @seenstat/core. Helpers build against this file; change it only together with every consumer.

/** The AI assistants we measure. Each maps to one OpenRouter model per tier. */
export type Engine = "chatgpt" | "claude" | "gemini" | "perplexity";

/** Cheap tier = a fast, low-cost model of each AI; deep tier = the larger paid models. */
export type Tier = "cheap" | "deep";

export interface EngineModel {
  engine: Engine;
  tier: Tier;
  /** OpenRouter model id, e.g. "openai/gpt-6-luna". Kept in one table in models.ts. */
  model: string;
  /** Human label shown in reports, e.g. "ChatGPT (GPT-6 Luna)". */
  label: string;
  /** Perplexity searches by itself; all others get the native web plugin. */
  search: "plugin" | "builtin";
  /** Estimated cost per answer in USD, measured. Used for budget planning only. */
  estimatedCostUsd: number;
}

export interface Source {
  url: string;
  domain: string;
  title?: string | null;
  /** Number of this source in the answer text, e.g. 13 for "[13]" (Perplexity: position in citations[] plus 1). Optional addition, 2026-12-02. */
  index?: number;
  /** The original redirect URL when the AI cited a redirect (Gemini) that was resolved. Optional addition, 2026-12-01. */
  redirectedFrom?: string;
}

export type AnswerStatus = "ok" | "error" | "unclear" | "skipped";

/** A provider an answer recommends, read by name. Optional addition, 2026-12-01. */
export interface Provider {
  /** As the answer writes it, without legal form, e.g. "Asana". */
  name: string;
  /** Own website of the provider when the answer text or its sources show it, e.g. "asana.com". Never guessed. */
  domain?: string;
  /** The key this provider is counted under in summary.competitors after merging spellings (e.g. "Jotform" for "Jotform AI"). Optional addition, 2026-12-02 (round 7). */
  key?: string;
}

export interface Answer {
  engine: Engine;
  model: string;
  question: string;
  /** 1-based repetition index (statistics over repeated runs). */
  run: number;
  status: AnswerStatus;
  /** Present when status is ok. */
  text?: string;
  /** Error message without any key material. */
  error?: string;
  /** Brand named in the text (whole word) or own domain in the text. */
  mentioned: boolean;
  /** An own page is among the sources. */
  cited: boolean;
  /** Rank among provider domains in the order of the text, null if not mentioned. */
  position: number | null;
  /** Provider domains named in the text (platforms excluded), in order of appearance. */
  providerDomains: string[];
  /**
   * Providers the answer recommends, by NAME, in order of appearance: own brand, platforms, directories and media excluded.
   * Read by one extra cheap call after the answers (see names.ts). Absent when that call did not run or failed.
   * Optional addition, 2026-12-01.
   */
  providers?: Provider[];
  sources: Source[];
  costUsd: number;
  durationMs: number;
}

export interface Rate {
  hits: number;
  total: number;
  /** hits / total, 0 when total is 0. */
  share: number;
  /** Wilson score interval, 95 %. */
  ci95: [number, number];
}

export interface EngineSummary {
  engine: Engine;
  label: string;
  mentioned: Rate;
  cited: Rate;
  /** Median position when mentioned, null if never mentioned. */
  medianPosition: number | null;
}

export interface Ranked {
  /** Competitors: the provider name (method "names") or the domain (method "domains"). Sources: the domain. */
  key: string;
  count: number;
  /** Competitors only: the provider's own site when known, e.g. "asana.com". Optional addition, 2026-12-01. */
  domain?: string;
}

export interface CheckSummary {
  overall: { mentioned: Rate; cited: Rate };
  perEngine: EngineSummary[];
  /**
   * Who the AIs recommend instead, most frequent first, each counted at most once per answer. With method "names" the key is
   * the provider name (the domain in `domain` when known); with "domains" only providers written as a web address count.
   */
  competitors: Ranked[];
  /** Where the AIs read (source domains), most frequent first. */
  sources: Ranked[];
  /**
   * How competitors were found: "names" (every counted answer was read for provider names) or "domains" (only web addresses in
   * the text; the name step did not run, failed or was not covered by the budget). Optional addition, 2026-12-01.
   */
  competitorMethod?: "names" | "domains";
  /**
   * Web addresses in the answer texts that look like the own domain written wrongly (e.g. "acme-shop.ch" for "acmeshop.ch"),
   * never found among the sources of any answer. Optional addition, 2026-12-02.
   */
  misspelledDomains?: { written: string; count: number; engines: Engine[] }[];
}

export interface CheckInput {
  /** The website to check, e.g. "example.com". Normalised to a bare host. */
  domain: string;
  /** Brand names to match as whole words. Derived from the site when empty. */
  brandTerms?: string[];
  /** ISO 3166-1 alpha-2, e.g. "CH". Derived from the TLD when empty, falls back to "US". */
  country?: string;
  /** BCP 47 language for the questions, e.g. "en", "de". Derived from country when empty. */
  language?: string;
  /** Buyer questions. Generated with suggestQuestions() when empty. */
  questions?: string[];
  engines?: Engine[];
  tier?: Tier;
  /** Repetitions per question and engine (1 to 5). AI answers vary run to run. */
  runs?: number;
  /** Hard budget for the whole check in USD. The run stops before exceeding it. */
  budgetUsd: number;
}

export interface CheckResult {
  input: Required<Pick<CheckInput, "domain" | "country" | "language" | "tier" | "runs">> & {
    brandTerms: string[];
    questions: string[];
    engines: Engine[];
  };
  answers: Answer[];
  summary: CheckSummary;
  costUsd: number;
  /** True when the budget stopped the run early. */
  stoppedByBudget: boolean;
  startedAt: string;
  finishedAt: string;
  /** Plain-language remarks (budget capped, sandbox, stop reason). Optional addition, 2026-12-01. */
  notes?: string[];
  /** Cost of reading the provider names (part of costUsd), 0 when that step did not run. Optional addition, 2026-12-01. */
  namesCostUsd?: number;
}

export interface QuestionSuggestion {
  brand: string;
  brandTerms: string[];
  /** What the business does, in a few words, e.g. "accounting software for freelancers". */
  category: string;
  /** For a local business the town or region its customers search in (e.g. "Emmental"), otherwise null. */
  city?: string | null;
  country: string;
  language: string;
  /** Neutral buyer questions that do NOT contain the brand name. */
  questions: string[];
  costUsd: number;
  /** Plain-language remarks, e.g. that the homepage could not be read. Optional addition, 2026-12-01. */
  notes?: string[];
  /** What the homepage showed: its title, and whether that title looks like a website builder's default. Optional addition, 2026-12-02. */
  site?: {
    title: string | null;
    defaultTitle: boolean;
    /** AI search robots that robots.txt blocks for "/" (empty: none; absent: robots.txt not readable). Optional addition, 2026-12-02 (round 5). */
    blockedBots?: string[];
    /** What the homepage says about where the business is: a street address, a phone number, the town or region. Optional addition, 2026-12-02 (round 7). */
    contact?: { address: boolean; phone: boolean; place: boolean };
  };
  /**
   * Kind of each question, in the order of `questions`: "general" (what a customer asks first, e.g. a carpenter in a region) or
   * "specialty" (a special product or service of this website). Optional addition, 2026-12-02 (round 4).
   */
  questionKinds?: ("general" | "specialty")[];
  /**
   * For each question, in the order of `questions`: the passage of the homepage that names the offer it asks about, checked in
   * code to be in the page text (e.g. "diverse Tische, wie z.B. Salontische"). Optional addition, 2026-12-02 (round 5).
   */
  questionEvidence?: string[];
}

export interface ProgressEvent {
  type: "planned" | "answer" | "done" | "budget";
  done: number;
  total: number;
  costUsd: number;
  answer?: Answer;
}

export interface RunOptions {
  /** OpenRouter API key. Never logged, never part of an error message. */
  openrouterKey: string;
  /** Free model, no web search, never charges. For tests and demos. */
  sandbox?: boolean;
  /** Free model id used in the sandbox, default SANDBOX_MODEL. Optional addition, 2026-12-01. */
  sandboxModel?: string;
  onProgress?: (event: ProgressEvent) => void;
  /** Max parallel requests, default 8. */
  concurrency?: number;
  /** Max output tokens per answer, default 6000. Lower values cap the cost of one answer. Optional addition, 2026-12-02. */
  maxTokens?: number;
  /** Injectable fetch for tests. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

// Implemented in the package (signatures fixed):
// export function suggestQuestions(input: { domain: string; country?: string; language?: string; count?: number; budgetUsd?: number }, options: RunOptions): Promise<QuestionSuggestion>;
// export function runCheck(input: CheckInput, options: RunOptions): Promise<CheckResult>;
// export function estimateCost(input: Pick<CheckInput, "engines" | "tier" | "runs"> & { questionCount: number }): number;
// export function summarize(answers: Answer[], labels?: Partial<Record<Engine, string>>, options?: { domain?: string }): CheckSummary;  (options 2026-12-02: with the domain, misspelledDomains is filled)
// export const MODELS: EngineModel[];
// export class QuestionsError extends Error { code: string; costUsd: number }  (thrown by suggestQuestions, 2026-12-02)
// export function isPublicAddress(address: string): boolean;  export function siteOf(domain: string): string;  (2026-12-02)
// export function textLooksAbusive(text: string): boolean;  (2026-12-02: coarse words, phone numbers, e-mail addresses)
