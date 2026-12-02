import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createCheck } from "@/lib/checks";
import { runPurge } from "@/lib/cron";
import { closeDb, query, queryOne } from "@/lib/db";
import { redact } from "@/lib/redact";
import { contentSecurityPolicy, SECURITY_HEADERS } from "@/lib/security-headers";
import { resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(closeDb);

describe("redact", () => {
  it("removes keys, bearer tokens and passwords in database addresses", () => {
    const out = redact(
      "fail sk-or-v1-abcdef1234567890 Bearer abc.def-123 postgres://user:hunter2@db.example/neondb postgresql://x:y@h/d mysql://a:b@c",
      {},
    );
    for (const secret of ["sk-or-v1-abcdef1234567890", "abc.def-123", "hunter2", "x:y@", "a:b@"]) expect(out).not.toContain(secret);
    expect(out).toContain("postgres://[credentials]@db.example/neondb");
  });

  it("removes the exact values of the secret settings", () => {
    const env = {
      DATABASE_URL: "postgres://owner:s3cret@ep-cool.eu-central-1.aws.neon.tech/neondb?sslmode=require",
      TURNSTILE_SECRET: "0x4AAAturnstile-secret",
      IP_HASH_SALT: "salt-value-123",
      OPENROUTER_API_KEY: "or-key-without-prefix-42",
      CRON_SECRET: "cron-secret-xyz",
    };
    const message = Object.values(env).join(" | ");
    const out = redact(message, env);
    for (const value of Object.values(env)) expect(out).not.toContain(value);
    expect(out).toContain("[DATABASE_URL]");
    expect(out).toContain("[CRON_SECRET]");
    expect(redact("x".repeat(1000), {})).toHaveLength(300);
  });
});

describe("cron route for the clean up", () => {
  const NOW = new Date("2026-12-01T12:00:00Z");
  const old = new Date(NOW.getTime() - 100 * 24 * 60 * 60 * 1000);

  async function oldCheck() {
    await createCheck({ domain: "old-shop.com", country: null, ipHash: "h", fake: true, dailyBudgetUsd: 35, now: old });
  }

  it("refuses without CRON_SECRET, and with a wrong or missing token, and deletes nothing", async () => {
    await oldCheck();
    expect(await runPurge(new Headers({ authorization: "Bearer anything" }), { env: {}, now: NOW })).toMatchObject({ status: 503 });
    const env = { CRON_SECRET: "the-right-secret" };
    for (const auth of [undefined, "Bearer wrong", "the-right-secret", "bearer the-right-secret", "Bearer the-right-secret2"]) {
      const headers = new Headers(auth === undefined ? {} : { authorization: auth });
      expect(await runPurge(headers, { env, now: NOW }), String(auth)).toMatchObject({ status: 401 });
    }
    expect(await query("select id from checks")).toHaveLength(1);
  });

  it("runs the clean up with the right token", async () => {
    await oldCheck();
    const result = await runPurge(new Headers({ authorization: "Bearer the-right-secret" }), { env: { CRON_SECRET: "the-right-secret" }, now: NOW });
    expect(result).toMatchObject({ status: 200, body: { ok: true, deleted: 1 } });
    expect(await queryOne("select id from checks")).toBeNull();
  });

  it("is scheduled once a day in vercel.json", async () => {
    const { readFileSync } = await import("node:fs");
    const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(config.crons).toEqual([{ path: "/api/cron/purge", schedule: expect.stringMatching(/^\d+ \d+ \* \* \*$/) }]);
  });

  it("logs no secret when the clean up fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const env = { CRON_SECRET: "the-right-secret", DATABASE_URL: "postgres://u:pw-very-secret@host/db" };
    const result = await runPurge(new Headers({ authorization: "Bearer the-right-secret" }), {
      env,
      now: NOW,
      purge: () => Promise.reject(new Error("connect failed: postgres://u:pw-very-secret@host/db")),
    });
    expect(result).toMatchObject({ status: 500, body: { error: "failed" } });
    expect(log.mock.calls.flat().join(" ")).not.toContain("pw-very-secret");
    log.mockRestore();
  });
});

describe("security headers", () => {
  it("sets a content security policy that only lets this site and Turnstile run scripts", () => {
    const csp = contentSecurityPolicy(false);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com");
    expect(csp).toContain("frame-src https://challenges.cloudflare.com");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain("unsafe-eval");
    expect(contentSecurityPolicy(true)).toContain("'unsafe-eval'");
    const names = SECURITY_HEADERS.map((h) => h.key);
    for (const name of ["Content-Security-Policy", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy"]) expect(names).toContain(name);
  });
});
