// Reads the environment in one place. Values never end up in logs or responses.
import { DEFAULT_DAILY_BUDGET_USD } from "./limits";

export type Env = Record<string, string | undefined>;

/** A live production deployment. Vercel sets VERCEL_ENV; other hosts set SEENSTAT_ENV=production. */
export function isProductionDeployment(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "production" || env.SEENSTAT_ENV === "production";
}

/** Running inside the test suite (vitest.config.ts sets SEENSTAT_TEST). */
export function isTest(env: Env = process.env): boolean {
  return env.SEENSTAT_TEST === "1" || Boolean(env.VITEST);
}

export type EngineMode =
  | { kind: "real"; openrouterKey: string }
  | { kind: "fake" }
  | { kind: "unavailable"; reason: "not_configured" | "fake_in_production" };

/**
 * Which engine runs a check.
 * SEENSTAT_FAKE_ENGINE=1 gives example results without any AI call, for building and testing the pages.
 * Guard: in production the fake engine is refused, and the check is not started at all (no silent switch to paid calls).
 */
export function engineMode(env: Env = process.env): EngineMode {
  if (env.SEENSTAT_FAKE_ENGINE === "1") {
    if (isProductionDeployment(env)) return { kind: "unavailable", reason: "fake_in_production" };
    return { kind: "fake" };
  }
  const key = env.OPENROUTER_API_KEY?.trim();
  if (!key) return { kind: "unavailable", reason: "not_configured" };
  return { kind: "real", openrouterKey: key };
}

/** Daily cap for the cost of all free checks together (USD). Default 28 (about CHF 25, below the CHF 30 a day may cost). */
export function dailyBudgetUsd(env: Env = process.env): number {
  const raw = env.DAILY_BUDGET_USD?.trim();
  if (!raw) return DEFAULT_DAILY_BUDGET_USD;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return DEFAULT_DAILY_BUDGET_USD;
  return value;
}

const DEV_SALT = "seenstat-local-development-salt";

/** Salt for hashing IP addresses. Required in production, a fixed value elsewhere. */
export function ipHashSalt(env: Env = process.env): string {
  const salt = env.IP_HASH_SALT?.trim();
  if (salt) return salt;
  if (isProductionDeployment(env)) throw new Error("IP_HASH_SALT is missing");
  return DEV_SALT;
}

/** Delay between fake answers, so the live progress can be seen. Tests set 0. */
export function fakeDelayMs(env: Env = process.env): number {
  const raw = env.SEENSTAT_FAKE_DELAY_MS?.trim();
  const value = raw ? Number(raw) : isTest(env) ? 0 : 350;
  return Number.isFinite(value) && value >= 0 ? value : 350;
}

/** The legal pages were reviewed: LEGAL_REVIEWED=yes removes the draft note. Read at build time (the pages are static). */
export function legalReviewed(env: Env = process.env): boolean {
  return env.LEGAL_REVIEWED?.trim().toLowerCase() === "yes";
}
