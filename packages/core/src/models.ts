// The one table of models. Each engine maps to one OpenRouter model per tier.
//
// Ids checked against GET https://openrouter.ai/api/v1/models (free, no key) on 2026-12-01.
// estimatedCostUsd is the cost of one answer with web search, measured with real calls (max_tokens 6000, native web plugin).
// It is used for planning and the budget guard only: the binding number is usage.cost of each answer.

import type { Engine, EngineModel, Tier } from "./types";

export const ENGINES: readonly Engine[] = ["chatgpt", "claude", "gemini", "perplexity"];

export const ENGINE_NAMES: Readonly<Record<Engine, string>> = {
  chatgpt: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  perplexity: "Perplexity",
};

export const MODELS: EngineModel[] = [
  // Cheap tier: a fast, low-cost model of each AI (what the free check uses).
  { engine: "chatgpt", tier: "cheap", model: "openai/gpt-6-luna", label: "ChatGPT (GPT-6 Luna)", search: "plugin", estimatedCostUsd: 0.034 },
  { engine: "claude", tier: "cheap", model: "anthropic/claude-sonnet-5.5", label: "Claude (Sonnet 5.5)", search: "plugin", estimatedCostUsd: 0.085 },
  { engine: "gemini", tier: "cheap", model: "google/gemini-3.5-flash-lite", label: "Gemini (3.5 Flash-Lite)", search: "plugin", estimatedCostUsd: 0.044 },
  { engine: "perplexity", tier: "cheap", model: "perplexity/sonar-pro-search", label: "Perplexity (Sonar Pro Search)", search: "builtin", estimatedCostUsd: 0.025 },
  // Deep tier: the larger paid models.
  { engine: "chatgpt", tier: "deep", model: "openai/gpt-6-astra", label: "ChatGPT (GPT-6 Astra)", search: "plugin", estimatedCostUsd: 0.287 },
  { engine: "claude", tier: "deep", model: "anthropic/claude-opus-5.5", label: "Claude (Opus 5.5)", search: "plugin", estimatedCostUsd: 0.154 },
  { engine: "gemini", tier: "deep", model: "google/gemini-4-argon", label: "Gemini (4 Argon)", search: "plugin", estimatedCostUsd: 0.035 },
  { engine: "perplexity", tier: "deep", model: "perplexity/sonar-pro-search", label: "Perplexity (Sonar Pro Search)", search: "builtin", estimatedCostUsd: 0.025 },
];

/**
 * Output price per token (USD) of the answer models, from GET /models on 2026-12-02. Used only for the budget guard: the most
 * an answer can cost beyond its estimate is max_tokens times this price. A model missing here is reserved at a multiple of
 * its estimate instead (cost.ts, answerReserveUsd).
 */
export const OUTPUT_PRICE_USD_PER_TOKEN: Readonly<Record<string, number>> = {
  "openai/gpt-6-luna": 0.0000005,
  "anthropic/claude-sonnet-5.5": 0.00001,
  "google/gemini-3.5-flash-lite": 0.0000025,
  "perplexity/sonar-pro-search": 0.000015,
  "openai/gpt-6-astra": 0.00005,
  "anthropic/claude-opus-5.5": 0.00002,
  "google/gemini-4-argon": 0.00002,
};

/** The cheapest capable model without web search, used once per check to read the homepage and draft questions. */
export const SUGGEST_MODEL = "anthropic/claude-haiku-5.5";
/** Planning estimate for that one call. Measured calls stay well below one cent; the guard uses a safe margin. */
export const SUGGEST_ESTIMATE_USD = 0.01;

/**
 * The model that reads the provider NAMES out of the answers after a check: one call without web search for up to
 * NAMES_ANSWERS_PER_CALL answers. Same cheap model as for drafting; GPT-6 Luna costs the same per token.
 * Prices from GET /models on 2026-12-01 (USD per token), used for the estimate before the call only.
 */
export const NAMES_MODEL = "anthropic/claude-haiku-5.5";
export const NAMES_PRICE_IN_USD = 0.0000001;
export const NAMES_PRICE_OUT_USD = 0.0000005;
/**
 * Planning estimate per answer for reading names, reserved in the budget before the answers are asked. An answer is about
 * 3'000 characters (16 answers measured: 0.3 to 0.4 cents in total); this keeps a margin of about two.
 */
export const NAMES_ESTIMATE_PER_ANSWER_USD = 0.0005;

/**
 * Free model for the sandbox: real network, real response shape, never charged. It never gets the web plugin, because web
 * search costs money even on a free model. Free models come and go: when the sandbox keeps getting 429 or 404, pick another
 * id ending in ":free" from GET /models and pass it as RunOptions.sandboxModel.
 * Checked 2026-12-01: this one answered; google/gemma-4-26b-a4b-it:free and gemma-4-31b-it:free were rate-limited upstream (429).
 */
export const SANDBOX_MODEL = "nvidia/nemotron-3.5-lightning:free";

export function isEngine(value: unknown): value is Engine {
  return typeof value === "string" && (ENGINES as readonly string[]).includes(value);
}

export function isTier(value: unknown): value is Tier {
  return value === "cheap" || value === "deep";
}

/** The model for an engine and tier. Throws for an unknown pair, which would be a bug in the table. */
export function modelFor(engine: Engine, tier: Tier): EngineModel {
  const found = MODELS.find((m) => m.engine === engine && m.tier === tier);
  if (!found) throw new Error(`@seenstat/core: no model for ${engine} in tier ${tier}`);
  return found;
}

/** Labels for one tier, for reports. */
export function labelsFor(tier: Tier): Record<Engine, string> {
  return Object.fromEntries(ENGINES.map((e) => [e, modelFor(e, tier).label])) as Record<Engine, string>;
}
