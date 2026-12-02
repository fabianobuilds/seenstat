// Stored checks: reuse within 30 days, the limit per visitor, the daily cap, retention, and reading a check.
import { randomBytes } from "node:crypto";
import { countryFromDomain, siteOf } from "@seenstat/core";
import { query, queryOne, transaction } from "./db";
import {
  CACHE_DAYS,
  CHECKS_PER_IP_PER_DAY,
  CHECKS_PER_SITE_PER_DAY,
  FAILED_BLOCK_HOURS,
  hourlyCapUsd,
  IP_HASH_KEEP_DAYS,
  RESERVED_COST_USD,
  RESULT_KEEP_DAYS,
  STALE_AFTER_MS,
  utcDayEnd,
  utcDayStart,
} from "./limits";
import type { CheckRow } from "./view";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Advisory lock for creating checks: the limits are checked and the row written as one step, also under parallel requests. */
const CREATE_LOCK = 7_316_002;

/** 12 characters, URL safe, not guessable. */
export function newCheckId(): string {
  return randomBytes(9).toString("base64url");
}

const cacheSince = (now: Date) => new Date(now.getTime() - CACHE_DAYS * DAY_MS);
const staleBefore = (now: Date) => new Date(now.getTime() - STALE_AFTER_MS);
const failedSince = (now: Date) => new Date(now.getTime() - FAILED_BLOCK_HOURS * 60 * 60 * 1000);
const hourAgo = (now: Date) => new Date(now.getTime() - 60 * 60 * 1000);

/** SQL: the row's domain is the site $n or one of its subdomains. Domains hold only letters, digits, hyphens and dots. */
const ofSite = (n: number) => `(domain = $${n}::text or right(domain, length($${n}::text) + 1) = '.' || $${n}::text)`;

/**
 * SQL for a failed check of the same site (any subdomain, any market) from the last FAILED_BLOCK_HOURS, shown instead of a new
 * one. Only a failure caused by the website itself counts (no usable questions from its homepage); an outage of the AIs, a
 * timeout or an installation that is not set up never locks a site.
 * Parameters: site, since, fake.
 */
const failedOfSite = (site: number, since: number, fake: number) =>
  `select id from checks
    where ${ofSite(site)} and status = 'failed' and error in ('questions_failed', 'page_unreadable')
      and created_at >= $${since}::timestamptz
      and coalesce((input->>'fake')::boolean, false) = $${fake}::boolean
    order by created_at desc limit 1`;

/** The market a check measures: the chosen one, or the one the ending of the domain gives (as the core derives it). */
export function effectiveCountry(domain: string, chosen: string | null): string {
  return chosen ?? countryFromDomain(domain);
}

/**
 * A check of the same domain and market from the last 30 days that is done with at least one usable answer, or still running
 * and not stale. Rows from before markets could be chosen store no country: they count for the market of the domain ending.
 * Example results of the fake engine only count while the fake engine is on, and real ones only while it is off.
 * Otherwise a check of the same site that failed within the last 24 hours: it is shown with its message instead of a new try.
 */
export async function findReusableCheck(domain: string, chosenCountry: string | null, fake: boolean, now: Date): Promise<string | null> {
  const row = await queryOne<{ id: string | null }>(
    `select coalesce(
       (select id from checks
         where domain = $1 and created_at >= $2::timestamptz
           and coalesce(country, $5) = $6
           and coalesce((input->>'fake')::boolean, false) = $3::boolean
           and ((status = 'done' and coalesce((result->'summary'->'overall'->'mentioned'->>'total')::int, 0) > 0)
                or (status in ('queued', 'running') and created_at >= $4::timestamptz))
         order by created_at desc limit 1),
       (${failedOfSite(7, 8, 3)})
     ) as id`,
    [
      domain,
      cacheSince(now).toISOString(),
      fake,
      staleBefore(now).toISOString(),
      countryFromDomain(domain),
      effectiveCountry(domain, chosenCountry),
      siteOf(domain),
      failedSince(now).toISOString(),
    ],
  );
  return row?.id ?? null;
}

export type CreateOutcome =
  | { kind: "created"; id: string }
  | { kind: "reused"; id: string }
  | { kind: "limit_ip" }
  | { kind: "limit_site" }
  | { kind: "busy" }
  | { kind: "daily_budget" };

/**
 * Creates a queued check when all limits allow it, as one step under a lock (also under parallel requests):
 * fewer than 3 new checks of this visitor today, fewer than 2 new checks of this site today (any subdomain, any market),
 * the checks of the last 60 minutes plus this one within a quarter of the daily cap, and today's checks plus the reserved
 * worst case of this one within the daily cap. Reuses a check of the same domain that appeared meanwhile, or a failed check
 * of the same site from the last 24 hours.
 */
export async function createCheck(args: {
  domain: string;
  /** The market the visitor chose, null for automatic. The row stores the effective market. */
  country: string | null;
  ipHash: string;
  fake: boolean;
  dailyBudgetUsd: number;
  now: Date;
}): Promise<CreateOutcome> {
  const { now } = args;
  const id = newCheckId();
  const country = effectiveCountry(args.domain, args.country);
  const input = { domain: args.domain, country: args.country, fake: args.fake };
  const [, rows] = await transaction([
    ["select pg_advisory_xact_lock($1)", [CREATE_LOCK]],
    [
      `with usage as (
         select
           (select count(*)::int from checks
             where ip_hash = $1 and created_at >= $2::timestamptz and created_at < $15::timestamptz) as ip_count,
           (select count(*)::int from checks
             where ${ofSite(17)} and created_at >= $2::timestamptz and created_at < $15::timestamptz) as site_count,
           (select coalesce(sum(cost_usd), 0)::float8 from checks
             where created_at >= $2::timestamptz and created_at < $15::timestamptz) as spent,
           (select coalesce(sum(cost_usd), 0)::float8 from checks
             where created_at >= $20::timestamptz) as spent_hour,
           (select id from checks
             where domain = $4 and created_at >= $10::timestamptz
               and coalesce(country, $16) = $5
               and coalesce((input->>'fake')::boolean, false) = $11::boolean
               and ((status = 'done' and coalesce((result->'summary'->'overall'->'mentioned'->>'total')::int, 0) > 0)
                    or (status in ('queued', 'running') and created_at >= $12::timestamptz))
             order by created_at desc limit 1) as existing_id,
           (${failedOfSite(17, 18, 11)}) as failed_id
       ), inserted as (
         insert into checks (id, domain, country, status, input, cost_usd, ip_hash, created_at, progress)
         select $3, $4, $5, 'queued', $6::jsonb, $7::float8, $1, $8::timestamptz, $13::jsonb
           from usage
          where usage.existing_id is null
            and usage.failed_id is null
            and usage.ip_count < $9::int
            and usage.site_count < $19::int
            and usage.spent + $7::float8 <= $14::float8
            and usage.spent_hour + $7::float8 <= $21::float8
         returning id
       )
       select usage.ip_count, usage.site_count, usage.spent, usage.spent_hour, usage.existing_id, usage.failed_id,
              (select id from inserted) as inserted_id
         from usage`,
      [
        args.ipHash,
        utcDayStart(now).toISOString(),
        id,
        args.domain,
        country,
        JSON.stringify(input),
        RESERVED_COST_USD,
        now.toISOString(),
        CHECKS_PER_IP_PER_DAY,
        cacheSince(now).toISOString(),
        args.fake,
        staleBefore(now).toISOString(),
        JSON.stringify({ stage: "starting", done: 0, total: 0 }),
        args.dailyBudgetUsd,
        utcDayEnd(now).toISOString(),
        countryFromDomain(args.domain),
        siteOf(args.domain),
        failedSince(now).toISOString(),
        CHECKS_PER_SITE_PER_DAY,
        hourAgo(now).toISOString(),
        hourlyCapUsd(args.dailyBudgetUsd),
      ],
    ],
  ]);
  const row = rows?.[0] as
    | {
        ip_count: number;
        site_count: number;
        spent: number;
        spent_hour: number;
        existing_id: string | null;
        failed_id: string | null;
        inserted_id: string | null;
      }
    | undefined;
  if (!row) throw new Error("createCheck: no result row");
  if (row.inserted_id) return { kind: "created", id: row.inserted_id };
  if (row.existing_id) return { kind: "reused", id: row.existing_id };
  if (row.failed_id) return { kind: "reused", id: row.failed_id };
  if (row.ip_count >= CHECKS_PER_IP_PER_DAY) return { kind: "limit_ip" };
  if (row.site_count >= CHECKS_PER_SITE_PER_DAY) return { kind: "limit_site" };
  if (row.spent + RESERVED_COST_USD > args.dailyBudgetUsd) return { kind: "daily_budget" };
  return { kind: "busy" };
}

/** Cost of all checks created on the UTC day of `now` (reserved while running, measured once done). */
export async function spentTodayUsd(now: Date): Promise<number> {
  const row = await queryOne<{ spent: number }>(
    "select coalesce(sum(cost_usd), 0)::float8 as spent from checks where created_at >= $1::timestamptz and created_at < $2::timestamptz",
    [utcDayStart(now).toISOString(), utcDayEnd(now).toISOString()],
  );
  return row?.spent ?? 0;
}

const CHECK_COLUMNS = "id, domain, status, input, result, progress, error, created_at, finished_at";

/**
 * Reads a check. Reading writes nothing, except once for a check queued or running for longer than the function may live:
 * that one is marked failed first.
 */
export async function getCheck(id: string, now: Date = new Date()): Promise<CheckRow | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  const row = await queryOne<CheckRow>(`select ${CHECK_COLUMNS} from checks where id = $1`, [id]);
  if (!row) return null;
  const unfinished = row.status === "queued" || row.status === "running";
  if (!unfinished || new Date(row.created_at).getTime() >= staleBefore(now).getTime()) return row;
  const updated = await queryOne<CheckRow>(
    `update checks set status = 'failed', error = 'timeout', finished_at = $2::timestamptz
      where id = $1 and status in ('queued', 'running') and created_at < $3::timestamptz
      returning ${CHECK_COLUMNS}`,
    [id, now.toISOString(), staleBefore(now).toISOString()],
  );
  return updated ?? queryOne<CheckRow>(`select ${CHECK_COLUMNS} from checks where id = $1`, [id]);
}

/**
 * Retention, run before every new check and once a day by the cron route (/api/cron/purge): deletes results older than RESULT_KEEP_DAYS and clears hashed IP
 * addresses older than IP_HASH_KEEP_DAYS (they only serve the limit per day). Returns what it removed.
 */
export async function purgeExpired(now: Date = new Date()): Promise<{ deleted: number; ipCleared: number }> {
  const resultsBefore = new Date(now.getTime() - RESULT_KEEP_DAYS * DAY_MS).toISOString();
  const ipBefore = new Date(now.getTime() - IP_HASH_KEEP_DAYS * DAY_MS).toISOString();
  const [deleted, checksCleared, waitlistCleared] = await transaction([
    ["delete from checks where created_at < $1::timestamptz returning id", [resultsBefore]],
    ["update checks set ip_hash = null where ip_hash is not null and created_at < $1::timestamptz returning id", [ipBefore]],
    ["update waitlist set ip_hash = null where ip_hash is not null and created_at < $1::timestamptz returning id", [ipBefore]],
  ]);
  return { deleted: deleted?.length ?? 0, ipCleared: (checksCleared?.length ?? 0) + (waitlistCleared?.length ?? 0) };
}
