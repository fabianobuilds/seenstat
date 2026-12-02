// The daily clean up, called by Vercel Cron (vercel.json) with "Authorization: Bearer <CRON_SECRET>".
// Without CRON_SECRET the route does nothing: it never runs for anyone who just calls the address.
import { createHash, timingSafeEqual } from "node:crypto";
import { purgeExpired } from "./checks";
import type { Env } from "./env";
import type { ApiResult } from "./http";
import { redact } from "./redact";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** True when the request carries exactly "Bearer <CRON_SECRET>". Compared in constant time. */
export function cronAuthorized(headers: Headers, secret: string): boolean {
  const given = headers.get("authorization") ?? "";
  return timingSafeEqual(digest(given), digest(`Bearer ${secret}`));
}

export async function runPurge(
  headers: Headers,
  deps: { env?: Env; now?: Date; purge?: typeof purgeExpired } = {},
): Promise<ApiResult> {
  const env = deps.env ?? process.env;
  const secret = env.CRON_SECRET?.trim();
  if (!secret) return { status: 503, body: { error: "not_configured" } };
  if (!cronAuthorized(headers, secret)) return { status: 401, body: { error: "unauthorized" } };
  try {
    const removed = await (deps.purge ?? purgeExpired)(deps.now ?? new Date());
    return { status: 200, body: { ok: true, ...removed } };
  } catch (error) {
    console.error(`[seenstat] retention failed: ${redact(error instanceof Error ? error.message : String(error), env)}`);
    return { status: 500, body: { error: "failed" } };
  }
}
