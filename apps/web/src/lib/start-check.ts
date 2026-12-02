// POST /api/check without the framework around it, so it can be tested directly.
import { createCheck, findReusableCheck, purgeExpired } from "./checks";
import { DOMAIN_ERROR_MESSAGES, normalizeDomain, systemResolver, validateDomain, type Resolver } from "./domain";
import { dailyBudgetUsd, engineMode, ipHashSalt, type Env } from "./env";
import type { ApiResult } from "./http";
import { clientIp, hashIp } from "./ip";
import { CHECKS_PER_IP_PER_DAY, CHECKS_PER_SITE_PER_DAY } from "./limits";
import { parseMarket } from "./markets";
import { redact } from "./redact";
import { verifyTurnstile } from "./turnstile";

export interface StartCheckDeps {
  env?: Env;
  resolver?: Resolver;
  fetch?: typeof fetch;
  now?: Date;
  /** Runs the check after the response (after() in the route). */
  schedule: (id: string) => void;
}

export const MESSAGES = {
  badRequest: "Please enter your website and try again.",
  unavailable: "Free checks are not available right now. Please try again later.",
  verification: "We could not verify that you are a person. Please reload the page and try again.",
  country: "Please choose one of the listed countries.",
  // The visitor first; the waitlist is only an extra line for agencies in the form (body.waitlist).
  limitIp: `You have used today's ${CHECKS_PER_IP_PER_DAY} free checks. Please try again tomorrow.`,
  limitSite: `This website was already checked ${CHECKS_PER_SITE_PER_DAY} times today. Please try again tomorrow.`,
  busy: "Many people are checking right now. Please try again in an hour.",
  dailyBudget: "Today's free checks are used up. Please try again tomorrow.",
} as const;

export async function startCheck(body: unknown, headers: Headers, deps: StartCheckDeps): Promise<ApiResult> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? new Date();
  if (!body || typeof body !== "object") return { status: 400, body: { error: "bad_request", message: MESSAGES.badRequest } };
  const { domain: rawDomain, country: rawCountry, turnstileToken } = body as Record<string, unknown>;

  const mode = engineMode(env);
  if (mode.kind === "unavailable") return { status: 503, body: { error: "unavailable", message: MESSAGES.unavailable } };
  const fake = mode.kind === "fake";

  const ip = clientIp(headers, env);
  const verified = await verifyTurnstile({ token: turnstileToken, action: "check", remoteip: ip }, { env, fetch: deps.fetch });
  if (!verified.ok) return { status: 403, body: { error: "verification_failed", message: MESSAGES.verification } };

  const normalized = normalizeDomain(rawDomain);
  if (!normalized.ok) {
    return {
      status: 400,
      body: { error: "invalid_domain", reason: normalized.error, message: DOMAIN_ERROR_MESSAGES[normalized.error] },
    };
  }
  const country = parseMarket(rawCountry);
  if (country === "invalid") return { status: 400, body: { error: "invalid_country", message: MESSAGES.country } };

  // A result of the same domain and market from the last 30 days is shown instead of measuring again.
  const reusable = await findReusableCheck(normalized.domain, country, fake, now);
  if (reusable) return { status: 200, body: { id: reusable, cached: true } };

  const checked = await validateDomain(normalized.domain, deps.resolver ?? systemResolver());
  if (!checked.ok) {
    return { status: 400, body: { error: "invalid_domain", reason: checked.error, message: DOMAIN_ERROR_MESSAGES[checked.error] } };
  }

  // Retention runs with every new check: results older than 90 days go, hashed IPs older than 2 days are cleared.
  await purgeExpired(now).catch((error: unknown) => {
    console.error(`[seenstat] retention failed: ${redact(error instanceof Error ? error.message : String(error), env)}`);
  });

  const outcome = await createCheck({
    domain: checked.domain,
    country,
    ipHash: hashIp(ip, ipHashSalt(env)),
    fake,
    dailyBudgetUsd: dailyBudgetUsd(env),
    now,
  });
  switch (outcome.kind) {
    case "created":
      deps.schedule(outcome.id);
      return { status: 202, body: { id: outcome.id, cached: false } };
    case "reused":
      return { status: 200, body: { id: outcome.id, cached: true } };
    case "limit_ip":
      return { status: 429, body: { error: "limit_ip", message: MESSAGES.limitIp, waitlist: "/waitlist" } };
    case "limit_site":
      return { status: 429, body: { error: "limit_site", message: MESSAGES.limitSite } };
    case "busy":
      return { status: 429, body: { error: "busy", message: MESSAGES.busy } };
    case "daily_budget":
      return { status: 429, body: { error: "daily_budget", message: MESSAGES.dailyBudget, waitlist: "/waitlist" } };
  }
}
