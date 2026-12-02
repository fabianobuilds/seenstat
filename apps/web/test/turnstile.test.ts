import { describe, expect, it } from "vitest";
import { verifyTurnstile } from "@/lib/turnstile";
import { baseEnv, siteverify } from "./helpers";

const env = baseEnv;

describe("verifyTurnstile", () => {
  it("accepts a valid token for the right action and hostname, and sends secret, token and IP", async () => {
    const mock = siteverify({ success: true, action: "check", hostname: "seenstat.test" });
    const outcome = await verifyTurnstile({ token: "tok", action: "check", remoteip: "203.0.113.9" }, { env, fetch: mock.fetch });
    expect(outcome).toEqual({ ok: true });
    expect(mock.calls[0]!.url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(mock.calls[0]!.body.get("secret")).toBe("test-secret");
    expect(mock.calls[0]!.body.get("response")).toBe("tok");
    expect(mock.calls[0]!.body.get("remoteip")).toBe("203.0.113.9");
  });

  it("fails closed without a secret, without a token or with a huge token", async () => {
    const mock = siteverify({ success: true, action: "check", hostname: "seenstat.test" });
    expect(await verifyTurnstile({ token: "tok", action: "check" }, { env: { ...env, TURNSTILE_SECRET: "" }, fetch: mock.fetch })).toMatchObject({ ok: false });
    expect(await verifyTurnstile({ token: undefined, action: "check" }, { env, fetch: mock.fetch })).toMatchObject({ ok: false });
    expect(await verifyTurnstile({ token: "x".repeat(3000), action: "check" }, { env, fetch: mock.fetch })).toMatchObject({ ok: false });
    expect(mock.calls).toHaveLength(0);
  });

  it("rejects a failed token, a wrong action and a wrong hostname", async () => {
    for (const result of [
      { success: false, "error-codes": ["invalid-input-response"] },
      { success: true, action: "waitlist", hostname: "seenstat.test" },
      { success: true, action: "check", hostname: "evil.example" },
    ]) {
      const mock = siteverify(result);
      expect(await verifyTurnstile({ token: "tok", action: "check" }, { env, fetch: mock.fetch })).toMatchObject({ ok: false });
    }
  });

  it("rejects when no hostnames are configured", async () => {
    const mock = siteverify({ success: true, action: "check", hostname: "seenstat.test" });
    const outcome = await verifyTurnstile({ token: "tok", action: "check" }, { env: { ...env, TURNSTILE_HOSTNAMES: "" }, fetch: mock.fetch });
    expect(outcome).toEqual({ ok: false, reason: "no_hostnames" });
  });

  it("fails closed on network errors and error statuses", async () => {
    const broken = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    expect(await verifyTurnstile({ token: "tok", action: "check" }, { env, fetch: broken })).toMatchObject({ ok: false });
    const mock = siteverify({ success: true }, 500);
    expect(await verifyTurnstile({ token: "tok", action: "check" }, { env, fetch: mock.fetch })).toMatchObject({ ok: false });
  });

  it("accepts Cloudflare's test keys only with the fake engine and never in production", async () => {
    const testResult = { success: true, hostname: "example.com", metadata: { result_with_testing_key: true } };
    const token = { token: "XXXX.DUMMY.TOKEN.XXXX", action: "check" as const };
    const fake = { ...env, SEENSTAT_FAKE_ENGINE: "1" };
    expect(await verifyTurnstile(token, { env: fake, fetch: siteverify(testResult).fetch })).toEqual({ ok: true });
    // With a real OpenRouter key a test key would start paid checks for anyone (a preview deployment)
    expect(await verifyTurnstile(token, { env: { ...env, OPENROUTER_API_KEY: "sk-or-v1-x" }, fetch: siteverify(testResult).fetch })).toEqual({
      ok: false,
      reason: "test_key_without_fake_engine",
    });
    for (const production of [{ VERCEL_ENV: "production" }, { SEENSTAT_ENV: "production" }]) {
      const outcome = await verifyTurnstile(token, { env: { ...fake, ...production }, fetch: siteverify(testResult).fetch });
      expect(outcome).toEqual({ ok: false, reason: "test_key_in_production" });
    }
  });

  it("refuses local host names in production", async () => {
    const pass = { success: true, action: "check", hostname: "seenstat.test" };
    for (const local of ["localhost", "127.0.0.1"]) {
      const production = { ...env, TURNSTILE_HOSTNAMES: `seenstat.test,${local}`, VERCEL_ENV: "production" };
      expect(await verifyTurnstile({ token: "t", action: "check" }, { env: production, fetch: siteverify(pass).fetch })).toEqual({
        ok: false,
        reason: "local_hostname_in_production",
      });
      // Outside production a local copy may list them
      const local_ = { ...env, TURNSTILE_HOSTNAMES: `seenstat.test,${local}` };
      expect(await verifyTurnstile({ token: "t", action: "check" }, { env: local_, fetch: siteverify(pass).fetch })).toEqual({ ok: true });
    }
  });
});
