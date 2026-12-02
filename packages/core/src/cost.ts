// Cost planning. The guard itself lives in run.ts; these are the numbers it plans with.

import { ENGINES, modelFor, NAMES_ESTIMATE_PER_ANSWER_USD, OUTPUT_PRICE_USD_PER_TOKEN } from "./models";
import type { CheckInput, Engine, EngineModel, Tier } from "./types";

/** Default budget of one check in USD. */
export const DEFAULT_BUDGET_USD = 0.5;
/** Hard ceiling of one check in USD, whatever the caller asks for. */
export const HARD_BUDGET_CAP_USD = 5;
/** Output tokens per answer when the caller sets none. Measured: the longest answer used about 1'800. */
export const DEFAULT_MAX_TOKENS = 6000;
export const MIN_MAX_TOKENS = 200;
export const MAX_MAX_TOKENS = 32000;
/**
 * Reserve per answer in flight: this many times the estimate (input and web searches vary with the answer), or the estimate
 * plus max_tokens at the output price, whichever is higher. Measured answers stayed below 1.5 times their estimate.
 */
export const RESERVE_FACTOR = 2;
/** For a model without a known output price: this many times the estimate. */
export const RESERVE_FACTOR_UNPRICED = 3;
/** Repetitions per question and engine. */
export const MIN_RUNS = 1;
export const MAX_RUNS = 5;

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Engines as given, deduplicated, in the canonical order; all four when empty. Throws on an unknown engine. */
export function resolveEngines(engines: readonly Engine[] | undefined): Engine[] {
  if (!engines || engines.length === 0) return [...ENGINES];
  for (const e of engines) if (!(ENGINES as readonly string[]).includes(e)) throw new RangeError(`Unknown engine "${String(e)}". Use: ${ENGINES.join(", ")}.`);
  return ENGINES.filter((e) => engines.includes(e));
}

export function resolveRuns(runs: number | undefined): number {
  const r = runs ?? MIN_RUNS;
  if (!Number.isInteger(r) || r < MIN_RUNS || r > MAX_RUNS) throw new RangeError(`runs must be a whole number from ${MIN_RUNS} to ${MAX_RUNS}, got ${String(runs)}.`);
  return r;
}

export function resolveTier(tier: Tier | undefined): Tier {
  const t = tier ?? "cheap";
  if (t !== "cheap" && t !== "deep") throw new RangeError(`tier must be "cheap" or "deep", got "${String(tier)}".`);
  return t;
}

/** The budget that applies: the requested one, never above the hard cap. Throws for zero, negative or not a number. */
export function effectiveBudget(budgetUsd: number): number {
  if (typeof budgetUsd !== "number" || !Number.isFinite(budgetUsd) || budgetUsd <= 0) throw new RangeError(`budgetUsd must be a positive number of USD, got ${String(budgetUsd)}.`);
  return Math.min(budgetUsd, HARD_BUDGET_CAP_USD);
}

/** Output tokens per answer: the given number, or DEFAULT_MAX_TOKENS. Throws for anything outside 200 to 32000. */
export function resolveMaxTokens(maxTokens: number | undefined): number {
  const m = maxTokens ?? DEFAULT_MAX_TOKENS;
  if (!Number.isInteger(m) || m < MIN_MAX_TOKENS || m > MAX_MAX_TOKENS) throw new RangeError(`maxTokens must be a whole number from ${MIN_MAX_TOKENS} to ${MAX_MAX_TOKENS}, got ${String(maxTokens)}.`);
  return m;
}

/**
 * The most one answer is assumed to cost while it is in flight, for the budget guard: max(RESERVE_FACTOR x base,
 * base + maxTokens x output price), where base is the estimate or the highest real cost of this model seen so far. Without a
 * known output price: RESERVE_FACTOR_UNPRICED x base.
 */
export function answerReserveUsd(model: Pick<EngineModel, "model" | "estimatedCostUsd">, maxTokens: number, highestSeenUsd = 0): number {
  const base = Math.max(model.estimatedCostUsd, highestSeenUsd);
  const price = OUTPUT_PRICE_USD_PER_TOKEN[model.model];
  if (price === undefined) return round6(base * RESERVE_FACTOR_UNPRICED);
  return round6(Math.max(base * RESERVE_FACTOR, base + maxTokens * price));
}

/** Cost of one question asked once to every chosen engine, in USD. */
export function costPerQuestion(engines: readonly Engine[], tier: Tier): number {
  return round6(engines.reduce((sum, e) => sum + modelFor(e, tier).estimatedCostUsd, 0));
}

/**
 * Estimated cost of a check in USD: questions times runs times the estimate per answer of each engine, plus reading the
 * provider names afterwards (NAMES_ESTIMATE_PER_ANSWER_USD per answer). Planning only.
 */
export function estimateCost(input: Pick<CheckInput, "engines" | "tier" | "runs"> & { questionCount: number }): number {
  const engines = resolveEngines(input.engines);
  const tier = resolveTier(input.tier);
  const runs = resolveRuns(input.runs);
  const questions = Math.max(0, Math.floor(input.questionCount));
  return round6(questions * runs * (costPerQuestion(engines, tier) + engines.length * NAMES_ESTIMATE_PER_ANSWER_USD));
}
