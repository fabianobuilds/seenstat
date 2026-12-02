// Server side check of a Cloudflare Turnstile token (canonical siteverify), per protected surface.
// Fails closed: no secret, no hostnames, a network error or an unexpected answer all reject the request.
import { engineMode, isProductionDeployment, type Env } from "./env";

/** Host names that only exist on the own computer. In production they would let tokens from a local copy pass. */
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type TurnstileAction = "check" | "waitlist";

export type TurnstileOutcome = { ok: true } | { ok: false; reason: string };

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

function expectedHostnames(env: Env): Set<string> {
  return new Set(
    (env.TURNSTILE_HOSTNAMES ?? "")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

interface SiteverifyResult {
  success?: boolean;
  action?: string;
  hostname?: string;
  "error-codes"?: string[];
  metadata?: { result_with_testing_key?: boolean };
}

export async function verifyTurnstile(
  input: { token: unknown; action: TurnstileAction; remoteip?: string },
  deps: { env?: Env; fetch?: typeof fetch } = {},
): Promise<TurnstileOutcome> {
  const env = deps.env ?? process.env;
  const doFetch = deps.fetch ?? fetch;
  const secret = env.TURNSTILE_SECRET?.trim();
  const { token } = input;
  if (!secret) return { ok: false, reason: "not_configured" };
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return { ok: false, reason: "missing_token" };

  let result: SiteverifyResult;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (input.remoteip && input.remoteip !== "unknown") body.set("remoteip", input.remoteip);
    const response = await doFetch(SITEVERIFY, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body,
    });
    if (!response.ok) return { ok: false, reason: "siteverify_http" };
    result = (await response.json()) as SiteverifyResult;
  } catch {
    return { ok: false, reason: "siteverify_unreachable" };
  }

  if (result.success !== true) return { ok: false, reason: "rejected" };

  // Cloudflare's official test keys answer with hostname example.com and no action. Allowed only together with the fake
  // engine (which never pays for anything) and never in production: a preview with a test secret and a real OpenRouter key
  // would otherwise start paid checks for anyone.
  if (result.metadata?.result_with_testing_key === true) {
    if (isProductionDeployment(env)) return { ok: false, reason: "test_key_in_production" };
    return engineMode(env).kind === "fake" ? { ok: true } : { ok: false, reason: "test_key_without_fake_engine" };
  }

  const hostnames = expectedHostnames(env);
  if (hostnames.size === 0) return { ok: false, reason: "no_hostnames" };
  if (isProductionDeployment(env) && [...hostnames].some((h) => LOCAL_HOSTNAMES.has(h))) {
    return { ok: false, reason: "local_hostname_in_production" };
  }
  if (result.action !== input.action) return { ok: false, reason: "wrong_action" };
  if (!result.hostname || !hostnames.has(result.hostname.toLowerCase())) return { ok: false, reason: "wrong_hostname" };
  return { ok: true };
}
