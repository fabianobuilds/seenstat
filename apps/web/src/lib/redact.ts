// Removes anything that looks like key material from a message before it is logged.
import type { Env } from "./env";

/** Environment variables whose values must never appear in a log line. */
export const SECRET_VARIABLES = ["DATABASE_URL", "TURNSTILE_SECRET", "IP_HASH_SALT", "OPENROUTER_API_KEY", "CRON_SECRET"] as const;

export function redact(message: string, env: Env = process.env): string {
  let out = message;
  // The exact values first (a database URL as a whole, before its parts are matched below)
  for (const name of SECRET_VARIABLES) {
    const value = env[name]?.trim();
    if (value && value.length >= 4) out = out.split(value).join(`[${name}]`);
  }
  return out
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[key]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [key]")
    .replace(/\b(postgres(?:ql)?):\/\/[^\s/@]+@/gi, "$1://[credentials]@")
    .replace(/:\/\/[^\s/@:]+:[^\s/@]+@/g, "://[credentials]@")
    .slice(0, 300);
}
