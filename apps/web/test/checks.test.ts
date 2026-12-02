import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createCheck, getCheck, purgeExpired, spentTodayUsd } from "@/lib/checks";
import { closeDb, query, queryOne } from "@/lib/db";
import { RESERVED_COST_USD } from "@/lib/limits";
import { MESSAGES, startCheck } from "@/lib/start-check";
import { toCheckView } from "@/lib/view";
import { fakeEnv, fakeResolver, headersFor, passCheck, publicResolver, realEnv, resetDb, sampleResult, siteverify } from "./helpers";

const NOW = new Date("2026-12-01T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function start(
  domain: string,
  opts: { ip?: string; env?: Record<string, string | undefined>; now?: Date; fetch?: typeof fetch; country?: unknown } = {},
) {
  const scheduled: string[] = [];
  const promise = startCheck({ domain, country: opts.country, turnstileToken: "tok" }, headersFor(opts.ip ?? "203.0.113.1"), {
    env: opts.env ?? fakeEnv,
    resolver: publicResolver,
    fetch: opts.fetch ?? passCheck().fetch,
    now: opts.now ?? NOW,
    schedule: (id) => scheduled.push(id),
  });
  return promise.then((result) => ({ ...result, scheduled }));
}

async function finish(id: string, domain: string, costUsd: number) {
  await query("update checks set status = 'done', result = $2::jsonb, cost_usd = $3::float8, finished_at = created_at where id = $1", [
    id,
    JSON.stringify(sampleResult(domain, { costUsd, mentionedEvery: 3 })),
    costUsd,
  ]);
}

beforeEach(resetDb);
afterAll(closeDb);

describe("POST /api/check logic", () => {
  it("refuses when no engine is configured", async () => {
    const result = await start("example.com", { env: { ...fakeEnv, SEENSTAT_FAKE_ENGINE: "" } });
    expect(result.status).toBe(503);
    expect(result.scheduled).toHaveLength(0);
  });

  it("refuses the fake engine in production, without falling back to paid calls", async () => {
    const result = await start("example.com", { env: { ...realEnv, SEENSTAT_FAKE_ENGINE: "1", VERCEL_ENV: "production" } });
    expect(result.status).toBe(503);
  });

  it("needs a valid Turnstile token", async () => {
    const result = await start("example.com", { fetch: siteverify({ success: false }).fetch });
    expect(result).toMatchObject({ status: 403, body: { error: "verification_failed" } });
  });

  it("refuses invalid and private domains with a clear reason", async () => {
    expect(await start("localhost")).toMatchObject({ status: 400, body: { error: "invalid_domain", reason: "not_public" } });
    expect(await start("192.168.0.1")).toMatchObject({ status: 400, body: { reason: "ip_address" } });
    const privateDns = await startCheck({ domain: "intern.example.net", turnstileToken: "tok" }, headersFor("203.0.113.1"), {
      env: fakeEnv,
      resolver: fakeResolver({ "intern.example.net": { v4: ["10.0.0.5"] } }),
      fetch: passCheck().fetch,
      now: NOW,
      schedule: () => {},
    });
    expect(privateDns).toMatchObject({ status: 400, body: { reason: "not_public" } });
    expect(await query("select id from checks")).toHaveLength(0);
  });

  it("creates a check, stores only the hashed IP and schedules the run", async () => {
    const result = await start("https://www.Example.com/about", { ip: "198.51.100.7" });
    expect(result.status).toBe(202);
    expect(result.body).toMatchObject({ cached: false });
    const id = result.body.id as string;
    expect(result.scheduled).toEqual([id]);
    const row = await queryOne<{ domain: string; ip_hash: string; status: string; cost_usd: number; input: { fake: boolean } }>(
      "select domain, ip_hash, status, cost_usd, input from checks where id = $1",
      [id],
    );
    expect(row).toMatchObject({ domain: "example.com", status: "queued", cost_usd: RESERVED_COST_USD, input: { fake: true } });
    expect(row!.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.ip_hash).not.toContain("198.51.100.7");
  });

  it("returns the stored result of the same domain within 30 days instead of measuring again", async () => {
    const first = await start("example.com");
    await finish(first.body.id as string, "example.com", 0.3);
    const again = await start("www.example.com", { ip: "203.0.113.99", now: new Date(NOW.getTime() + 29 * DAY) });
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ id: first.body.id, cached: true });
    expect(again.scheduled).toHaveLength(0);
  });

  it("says when the reused check ran and from when a new one is possible", async () => {
    const first = await start("example.com");
    await finish(first.body.id as string, "example.com", 0.3);
    const again = await start("example.com", { ip: "203.0.113.99", now: new Date(NOW.getTime() + 12 * DAY) });
    expect(again.body).toEqual({ id: first.body.id, cached: true });
    const view = toCheckView((await getCheck(again.body.id as string, new Date(NOW.getTime() + 12 * DAY)))!);
    expect(view.createdAt).toBe("2026-12-01T12:00:00.000Z");
    expect(view.nextCheckFrom).toBe("2026-12-31T12:00:00.000Z");
  });

  it("also returns a check of the same domain that is still running", async () => {
    const first = await start("example.com");
    const again = await start("example.com", { ip: "203.0.113.99", now: new Date(NOW.getTime() + 60_000) });
    expect(again.body).toEqual({ id: first.body.id, cached: true });
  });

  it("measures again after 30 days, after a failure and after a result without usable answers", async () => {
    const first = await start("example.com");
    await finish(first.body.id as string, "example.com", 0.3);
    const later = await start("example.com", { now: new Date(NOW.getTime() + 31 * DAY) });
    expect(later.status).toBe(202);

    // A check that failed because of the website is shown for 24 hours (with its message), then the site can be checked again
    const failing = await start("example.org", { ip: "203.0.113.20" });
    await query("update checks set status = 'failed', error = 'questions_failed' where id = $1", [failing.body.id]);
    expect((await start("example.org", { ip: "203.0.113.20", now: new Date(NOW.getTime() + 60_000) })).body).toEqual({
      id: failing.body.id,
      cached: true,
    });
    expect((await start("example.org", { ip: "203.0.113.21", now: new Date(NOW.getTime() + 25 * 60 * 60_000) })).status).toBe(202);

    const empty = await start("example.net", { ip: "203.0.113.30" });
    const result = sampleResult("example.net");
    result.answers = result.answers.map((a) => ({ ...a, status: "error" as const }));
    result.summary.overall.mentioned = { hits: 0, total: 0, share: 0, ci95: [0, 0] };
    await query("update checks set status = 'done', result = $2::jsonb where id = $1", [empty.body.id, JSON.stringify(result)]);
    expect((await start("example.net", { ip: "203.0.113.30", now: new Date(NOW.getTime() + 60_000) })).status).toBe(202);
  });

  it("does not reuse a stale check that never finished", async () => {
    const first = await start("example.com");
    const later = new Date(NOW.getTime() + 10 * 60_000);
    expect((await start("example.com", { now: later })).status).toBe(202);
    const stale = await getCheck(first.body.id as string, later);
    expect(stale).toMatchObject({ status: "failed", error: "timeout" });
  });

  it("allows 3 new checks per hashed IP and UTC day", async () => {
    for (const domain of ["a-shop.com", "b-shop.com", "c-shop.com"]) {
      expect((await start(domain, { ip: "203.0.113.5" })).status).toBe(202);
    }
    const fourth = await start("d-shop.com", { ip: "203.0.113.5" });
    expect(fourth).toMatchObject({ status: 429, body: { error: "limit_ip", waitlist: "/waitlist" } });
    // A cached result still works for the same visitor
    expect((await start("a-shop.com", { ip: "203.0.113.5" })).status).toBe(200);
    // Another visitor is not affected
    expect((await start("d-shop.com", { ip: "203.0.113.6" })).status).toBe(202);
    // The next UTC day starts fresh
    const tomorrow = new Date("2026-12-02T00:00:01Z");
    expect((await start("e-shop.com", { ip: "203.0.113.5", now: tomorrow })).status).toBe(202);
  });

  it("stops at the daily cap: spent today plus the reserved worst case must stay within DAILY_BUDGET_USD", async () => {
    const env = { ...fakeEnv, DAILY_BUDGET_USD: "2" };
    // Two hours apart, so the brake per hour (a quarter of the cap, at least one check) does not stop the second one
    const first = await start("a-shop.com", { ip: "203.0.113.1", env, now: new Date(NOW.getTime() - 2 * 60 * 60_000) });
    const second = await start("b-shop.com", { ip: "203.0.113.2", env });
    expect([first.status, second.status]).toEqual([202, 202]);
    expect(await spentTodayUsd(NOW)).toBeCloseTo(2 * RESERVED_COST_USD);
    const third = await start("c-shop.com", { ip: "203.0.113.3", env });
    expect(third).toMatchObject({ status: 429, body: { error: "daily_budget", waitlist: "/waitlist" } });

    // Once a check is done, its measured cost replaces the reservation and frees budget
    await finish(first.body.id as string, "a-shop.com", 0.05);
    expect(await spentTodayUsd(NOW)).toBeCloseTo(0.05 + RESERVED_COST_USD);
    expect((await start("c-shop.com", { ip: "203.0.113.3", env, now: new Date(NOW.getTime() + 2 * 60 * 60_000) })).status).toBe(202);

    // Yesterday's cost does not count today
    expect(await spentTodayUsd(new Date("2026-12-02T08:00:00Z"))).toBe(0);
  });

  it("stores the market: the chosen one, or the one of the domain ending", async () => {
    const auto = await start("example.com");
    const chosen = await start("example.org", { country: "ch" });
    const swiss = await start("example.ch", { ip: "203.0.113.40" });
    const rows = await query<{ id: string; country: string; input: { country: string | null } }>("select id, country, input from checks");
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(auto.body.id as string)).toMatchObject({ country: "US", input: { country: null } });
    expect(byId.get(chosen.body.id as string)).toMatchObject({ country: "CH", input: { country: "CH" } });
    expect(byId.get(swiss.body.id as string)).toMatchObject({ country: "CH", input: { country: null } });
  });

  it("reuses a result only for the same market; another market measures again", async () => {
    const us = await start("example.com");
    await finish(us.body.id as string, "example.com", 0.3);
    const later = new Date(NOW.getTime() + DAY);
    expect((await start("example.com", { ip: "203.0.113.70", now: later, country: "US" })).body).toEqual({ id: us.body.id, cached: true });
    const german = await start("example.com", { ip: "203.0.113.70", now: later, country: "DE" });
    expect(german.status).toBe(202);
    expect(german.body.id).not.toBe(us.body.id);
    // A row from before markets could be chosen (no country) counts for the market of the ending
    await query("update checks set country = null where id = $1", [us.body.id]);
    expect((await start("example.com", { ip: "203.0.113.71", now: later })).body).toEqual({ id: us.body.id, cached: true });
  });

  it("accepts only the listed markets", async () => {
    for (const country of ["US", "gb", "CH", "DE", "AT", "FR", "IT", "", null]) {
      await resetDb();
      expect((await start("example.com", { country })).status, String(country)).toBe(202);
    }
    for (const country of ["XX", "ES", "USA", 7, { code: "CH" }]) {
      expect(await start("example.com", { country }), String(country)).toMatchObject({ status: 400, body: { error: "invalid_country" } });
    }
  });

  it("speaks to the visitor first when a limit is reached; the waitlist is only an extra for agencies", async () => {
    expect(MESSAGES.dailyBudget).toBe("Today's free checks are used up. Please try again tomorrow.");
    expect(MESSAGES.limitIp).toBe("You have used today's 3 free checks. Please try again tomorrow.");
    for (const message of [MESSAGES.dailyBudget, MESSAGES.limitIp]) expect(message).not.toMatch(/waitlist|agenc/i);
    const env = { ...fakeEnv, DAILY_BUDGET_USD: "0.5" };
    const capped = await start("a-shop.com", { env });
    expect(capped).toMatchObject({ status: 429, body: { error: "daily_budget", message: MESSAGES.dailyBudget, waitlist: "/waitlist" } });
  });

  it("keeps example results and real results apart", async () => {
    const fake = await start("example.com");
    await finish(fake.body.id as string, "example.com", 0);
    const real = await start("example.com", { env: realEnv });
    expect(real.status).toBe(202);
    expect(real.body.id).not.toBe(fake.body.id);
  });

  it("allows 2 new checks per site and day, whatever the subdomain and the market", async () => {
    expect((await start("shop.example.com", { ip: "203.0.113.41" })).status).toBe(202);
    expect((await start("blog.example.com", { ip: "203.0.113.42", country: "DE" })).status).toBe(202);
    const third = await start("www2.example.com", { ip: "203.0.113.43", country: "FR" });
    expect(third).toMatchObject({ status: 429, body: { error: "limit_site", message: MESSAGES.limitSite } });
    // Another site is not affected, a site that only ends the same is not the same site
    expect((await start("myexample.com", { ip: "203.0.113.44" })).status).toBe(202);
    // The next UTC day starts fresh
    expect((await start("docs.example.com", { ip: "203.0.113.45", now: new Date("2026-12-02T00:00:01Z") })).status).toBe(202);
  });

  it("shows a failed check of the same site for 24 hours, also for another subdomain and market", async () => {
    const failed = await start("shop.example.com", { ip: "203.0.113.50" });
    await query("update checks set status = 'failed', error = 'questions_failed', cost_usd = 0.003 where id = $1", [failed.body.id]);
    const again = await start("example.com", { ip: "203.0.113.51", country: "DE", now: new Date(NOW.getTime() + 60 * 60_000) });
    expect(again.body).toEqual({ id: failed.body.id, cached: true });
    const view = toCheckView((await getCheck(failed.body.id as string))!);
    expect(view.status).toBe("failed");
    expect(view.retryFrom).toBe("2026-12-02T12:00:00.000Z");
    // An unreadable homepage is caused by the website as well
    await resetDb();
    const unreadable = await start("shop.example.com", { ip: "203.0.113.54" });
    await query("update checks set status = 'failed', error = 'page_unreadable' where id = $1", [unreadable.body.id]);
    expect((await start("example.com", { ip: "203.0.113.55", now: new Date(NOW.getTime() + 60 * 60_000) })).body).toEqual({ id: unreadable.body.id, cached: true });
    // An outage of the AIs, a timeout or an installation that is not set up never blocks the site
    for (const code of ["engine_error", "timeout", "not_configured"]) {
      await resetDb();
      const other = await start("shop.example.com", { ip: "203.0.113.53" });
      await query("update checks set status = 'failed', error = $2 where id = $1", [other.body.id, code]);
      expect((await start("example.com", { ip: "203.0.113.52", now: new Date(NOW.getTime() + 60 * 60_000) })).status, code).toBe(202);
    }
  });

  it("brakes per hour: the checks of the last 60 minutes may reserve a quarter of the daily cap", async () => {
    const env = { ...fakeEnv, DAILY_BUDGET_USD: "8" };
    // A quarter of 8 USD is 2 USD: two checks of 0.95 USD fit, the third does not
    expect((await start("a-shop.com", { ip: "203.0.113.61", env })).status).toBe(202);
    expect((await start("b-shop.com", { ip: "203.0.113.62", env })).status).toBe(202);
    const third = await start("c-shop.com", { ip: "203.0.113.63", env, now: new Date(NOW.getTime() + 10 * 60_000) });
    expect(third).toMatchObject({ status: 429, body: { error: "busy", message: "Many people are checking right now. Please try again in an hour." } });
    // An hour later it works again
    expect((await start("c-shop.com", { ip: "203.0.113.63", env, now: new Date(NOW.getTime() + 61 * 60_000) })).status).toBe(202);
    // A small cap still allows one check per hour
    await resetDb();
    expect((await start("d-shop.com", { ip: "203.0.113.64", env: { ...fakeEnv, DAILY_BUDGET_USD: "2" } })).status).toBe(202);
  });

  it("counts an IPv6 visitor by the /64 network", async () => {
    const domains = ["v6-a.com", "v6-b.com", "v6-c.com", "v6-d.com"];
    const ips = ["2001:db8:1:2::1", "2001:db8:1:2::2", "2001:db8:1:2:ffff::9", "2001:db8:1:2:abcd::1"];
    const results = [];
    for (let i = 0; i < 4; i++) results.push((await start(domains[i]!, { ip: ips[i]! })).status);
    expect(results).toEqual([202, 202, 202, 429]);
    // Another /64 is another visitor
    expect((await start("v6-e.com", { ip: "2001:db8:1:3::1" })).status).toBe(202);
  });

  it("does not exceed the limits under parallel requests", async () => {
    const results = await Promise.all(
      ["p1.com", "p2.com", "p3.com", "p4.com", "p5.com", "p6.com"].map((domain) =>
        createCheck({ domain, country: null, ipHash: "same", fake: true, dailyBudgetUsd: 35, now: NOW }),
      ),
    );
    expect(results.filter((r) => r.kind === "created")).toHaveLength(3);
    expect(results.filter((r) => r.kind === "limit_ip")).toHaveLength(3);
  });
});

describe("retention", () => {
  const old = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

  async function insert(id: string, createdAt: string) {
    await query(
      "insert into checks (id, domain, status, input, ip_hash, created_at) values ($1, $2, 'done', '{}'::jsonb, $3, $4::timestamptz)",
      [id, `${id}.com`, "f".repeat(64), createdAt],
    );
  }

  it("deletes results older than 90 days and clears hashed IPs older than 2 days", async () => {
    await insert("fresh", old(1));
    await insert("week", old(7));
    await insert("almost", old(89));
    await insert("expired", old(91));
    await query("insert into waitlist (email, agency, clients, ip_hash, created_at) values ('a@b.example', 'A', 1, 'h1', $1::timestamptz)", [old(3)]);
    await query("insert into waitlist (email, agency, clients, ip_hash, created_at) values ('c@d.example', 'C', 1, 'h2', $1::timestamptz)", [old(1)]);

    expect(await purgeExpired(NOW)).toEqual({ deleted: 1, ipCleared: 3 });

    const checks = await query<{ id: string; ip_hash: string | null }>("select id, ip_hash from checks order by id");
    expect(checks.map((c) => c.id)).toEqual(["almost", "fresh", "week"]);
    expect(Object.fromEntries(checks.map((c) => [c.id, c.ip_hash !== null]))).toEqual({ almost: false, fresh: true, week: false });
    const waitlist = await query<{ email: string; ip_hash: string | null }>("select email, ip_hash from waitlist order by email");
    expect(waitlist).toEqual([
      { email: "a@b.example", ip_hash: null },
      { email: "c@d.example", ip_hash: "h2" },
    ]);
    // The waitlist entry itself stays: only the hash goes
    expect(await purgeExpired(NOW)).toEqual({ deleted: 0, ipCleared: 0 });
  });

  it("runs with every new check", async () => {
    await insert("expired", old(120));
    expect((await start("example.com")).status).toBe(202);
    expect(await query("select id from checks where id = 'expired'")).toHaveLength(0);
  });

  it("does not let a failed clean up block a new check", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // Without the waitlist table the clean up fails (and rolls back as a whole); the check must start anyway
    await query("alter table waitlist rename to waitlist_moved");
    try {
      expect((await start("example.com")).status).toBe(202);
      expect(log.mock.calls.flat().join(" ")).toContain("retention failed");
    } finally {
      await query("alter table waitlist_moved rename to waitlist");
      log.mockRestore();
    }
  });
});

describe("getCheck", () => {
  it("only reads: a finished or fresh check is not written to", async () => {
    const first = await start("example.com");
    await query("update checks set progress = '{\"stage\":\"answers\",\"done\":3,\"total\":16}'::jsonb, status = 'running' where id = $1", [first.body.id]);
    const before = await queryOne<{ xmin: string }>("select xmin::text from checks where id = $1", [first.body.id]);
    await getCheck(first.body.id as string, new Date(NOW.getTime() + 60_000));
    const after = await queryOne<{ xmin: string }>("select xmin::text from checks where id = $1", [first.body.id]);
    expect(after!.xmin).toBe(before!.xmin);
    // A stale one is marked failed once
    expect(await getCheck(first.body.id as string, new Date(NOW.getTime() + 10 * 60_000))).toMatchObject({ status: "failed", error: "timeout" });
  });

  it("returns null for unknown or malformed ids", async () => {
    expect(await getCheck("unknown-id")).toBeNull();
    expect(await getCheck("../../etc")).toBeNull();
  });
});
