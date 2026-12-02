// The agency waitlist: checks the fields and stores one entry per email address. No email is sent (later).
// The answer is the same whether an address was on the list or not, so nobody can find out who signed up.
import { transaction } from "./db";
import { normalizeDomain } from "./domain";
import { ipHashSalt, type Env } from "./env";
import type { ApiResult } from "./http";
import { clientIp, hashIp } from "./ip";
import { utcDayEnd, utcDayStart } from "./limits";
import { verifyTurnstile } from "./turnstile";
import { WAITLIST_MESSAGES, cleanAgency, cleanClients, cleanEmail } from "./waitlist-rules";

export interface WaitlistEntry {
  email: string;
  agency: string;
  clients: number;
  website: string | null;
}

export type FieldErrors = Partial<Record<keyof WaitlistEntry, string>>;

export function parseWaitlist(body: unknown): { ok: true; entry: WaitlistEntry } | { ok: false; errors: FieldErrors } {
  const fields = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const errors: FieldErrors = {};

  const email = cleanEmail(fields.email);
  if (email === null) errors.email = WAITLIST_MESSAGES.email;
  const agency = cleanAgency(fields.agency);
  if (agency === null) errors.agency = WAITLIST_MESSAGES.agency;
  const clients = cleanClients(fields.clients);
  if (clients === null) errors.clients = WAITLIST_MESSAGES.clients;

  let website: string | null = null;
  const websiteRaw = typeof fields.website === "string" ? fields.website.trim() : "";
  if (websiteRaw) {
    const normalized = normalizeDomain(websiteRaw);
    if (normalized.ok) website = normalized.domain;
    else errors.website = WAITLIST_MESSAGES.website;
  }

  if (email === null || agency === null || clients === null || Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, entry: { email, agency, clients, website } };
}

/** New entries per hashed IP and UTC day: enough for a person, too few to fill the list with invented agencies. */
export const WAITLIST_PER_IP_PER_DAY = 3;
const WAITLIST_LOCK = 7_316_003;

export const WAITLIST_LIMIT_MESSAGE = `You have added ${WAITLIST_PER_IP_PER_DAY} entries today. Please try again tomorrow.`;

/**
 * Stores the entry unless this visitor added WAITLIST_PER_IP_PER_DAY entries today. The same email address twice is not an
 * error and is not reported either: the caller answers the same in both cases.
 */
export async function joinWaitlist(entry: WaitlistEntry, ipHash: string, now: Date = new Date()): Promise<{ limited: boolean }> {
  const [, rows] = await transaction([
    ["select pg_advisory_xact_lock($1)", [WAITLIST_LOCK]],
    [
      `with usage as (
         select count(*)::int as today from waitlist
          where ip_hash = $5 and created_at >= $7::timestamptz and created_at < $8::timestamptz
       ), inserted as (
         insert into waitlist (email, agency, clients, website, ip_hash, created_at)
         select $1, $2, $3::int, $4, $5, $6::timestamptz from usage where usage.today < $9::int
         on conflict (email) do nothing
         returning id
       )
       select usage.today from usage`,
      [
        entry.email,
        entry.agency,
        entry.clients,
        entry.website,
        ipHash,
        now.toISOString(),
        utcDayStart(now).toISOString(),
        utcDayEnd(now).toISOString(),
        WAITLIST_PER_IP_PER_DAY,
      ],
    ],
  ]);
  const today = Number((rows?.[0] as { today?: number } | undefined)?.today ?? 0);
  return { limited: today >= WAITLIST_PER_IP_PER_DAY };
}

export async function startWaitlist(
  body: unknown,
  headers: Headers,
  deps: { env?: Env; fetch?: typeof fetch; now?: Date } = {},
): Promise<ApiResult> {
  const env = deps.env ?? process.env;
  if (!body || typeof body !== "object") {
    return { status: 400, body: { error: "bad_request", message: "Please fill in the form and try again." } };
  }
  const ip = clientIp(headers, env);
  const verified = await verifyTurnstile(
    { token: (body as Record<string, unknown>).turnstileToken, action: "waitlist", remoteip: ip },
    { env, fetch: deps.fetch },
  );
  if (!verified.ok) {
    return {
      status: 403,
      body: { error: "verification_failed", message: "We could not verify that you are a person. Please reload the page and try again." },
    };
  }
  const parsed = parseWaitlist(body);
  if (!parsed.ok) {
    return { status: 400, body: { error: "invalid_fields", message: "Please check the highlighted fields.", fields: parsed.errors } };
  }
  const { limited } = await joinWaitlist(parsed.entry, hashIp(ip, ipHashSalt(env)), deps.now);
  if (limited) return { status: 429, body: { error: "limit", message: WAITLIST_LIMIT_MESSAGE } };
  return { status: 200, body: { ok: true } };
}
