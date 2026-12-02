// Fixed rules of the free check. The daily cap itself comes from DAILY_BUDGET_USD (env.ts).
import type { Engine } from "@seenstat/core";

/** The four AIs of the free check, in display order. */
export const ENGINES: Engine[] = ["chatgpt", "claude", "gemini", "perplexity"];

export const ENGINE_NAMES: Record<Engine, string> = {
  chatgpt: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  perplexity: "Perplexity",
};

/** Buyer questions per free check. */
export const QUESTION_COUNT = 4;
/** Hard budget of runCheck for one free check (USD). */
export const CHECK_BUDGET_USD = 0.9;
/** Hard budget for writing the questions (USD). */
export const QUESTIONS_BUDGET_USD = 0.05;
/** What a new check reserves against the daily cap until its real cost is known: the worst case. */
export const RESERVED_COST_USD = CHECK_BUDGET_USD + QUESTIONS_BUDGET_USD;

/** A result of the same domain (and market) is reused for this many days. */
export const CACHE_DAYS = 30;
/** Results are deleted this many days after the check. */
export const RESULT_KEEP_DAYS = 90;
/** The hashed IP address is cleared this many days after it was stored (it only serves the daily limit). */
export const IP_HASH_KEEP_DAYS = 2;
/** New checks per hashed IP (an IPv6 address counts as its /64 network) and UTC day. */
export const CHECKS_PER_IP_PER_DAY = 3;
/** New checks per registrable domain (site) and UTC day, whatever the subdomain and the market. */
export const CHECKS_PER_SITE_PER_DAY = 2;
/** A failed check is shown instead of a new one for this long, for the same site (so a page that breaks the check cannot be retried endlessly). */
export const FAILED_BLOCK_HOURS = 24;
/** Checks started within any 60 minutes may reserve at most this share of the daily cap (at least one check). */
export const HOURLY_SHARE = 0.25;
/** Default of DAILY_BUDGET_USD: about CHF 25, with room below the CHF 30 that a day may cost at most. */
export const DEFAULT_DAILY_BUDGET_USD = 28;
/** Parallel requests of one free check. */
export const CHECK_CONCURRENCY = 4;
/** Output tokens per answer of the free check. Measured answers needed up to about 1,800; the cap limits the cost of one answer. */
export const ANSWER_MAX_TOKENS = 2500;
/**
 * Cost counted for a check that failed while writing the questions, when the core does not report it: the hard cap of that step
 * (QUESTIONS_BUDGET_USD). The real cost is unknown then, and the step can never spend more.
 */
export const QUESTIONS_FAILURE_USD = QUESTIONS_BUDGET_USD;

/** What the checks started within the last 60 minutes may reserve together. */
export function hourlyCapUsd(dailyBudgetUsd: number): number {
  return Math.max(dailyBudgetUsd * HOURLY_SHARE, RESERVED_COST_USD);
}

/** The background run gives up after this long, before the 300 s limit of the function. */
export const RUN_TIMEOUT_MS = 280_000;
/** A check still queued or running after this long is reported as failed (the function was stopped). */
export const STALE_AFTER_MS = 330_000;

/** Start of the UTC day of `now`: daily limits count from here. */
export function utcDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Start of the next UTC day. */
export function utcDayEnd(now: Date): Date {
  return new Date(utcDayStart(now).getTime() + 24 * 60 * 60 * 1000);
}

/** When a new check of the same website (and market) is possible: CACHE_DAYS after this one was started. */
export function nextCheckFrom(createdAt: Date | string): Date {
  return new Date(new Date(createdAt).getTime() + CACHE_DAYS * 24 * 60 * 60 * 1000);
}

/** When a website whose check failed can be checked again. */
export function retryFrom(createdAt: Date | string): Date {
  return new Date(new Date(createdAt).getTime() + FAILED_BLOCK_HOURS * 60 * 60 * 1000);
}

/**
 * The planned agency plan, in ONE place: every text about it (home page, waitlist, result page) is made from these values.
 * Prices may still change; change them only here.
 */
export const AGENCY_PLAN = {
  status: "planned",
  currency: "CHF",
  basePerMonth: 49,
  perClientPerMonth: 39,
  questionsPerClient: 10,
  frequency: "weekly",
  reportLanguages: ["English", "German"],
} as const;
