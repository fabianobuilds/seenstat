import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, query } from "@/lib/db";
import { parseWaitlist, startWaitlist, WAITLIST_LIMIT_MESSAGE, WAITLIST_PER_IP_PER_DAY } from "@/lib/waitlist";
import { baseEnv, headersFor, passWaitlist, passCheck, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(closeDb);

const valid = { email: "Owner@Agency-Example.com ", agency: " Example  Agency ", clients: "12", website: "https://www.agency-example.com/", turnstileToken: "tok" };

describe("parseWaitlist", () => {
  it("normalises a valid entry", () => {
    expect(parseWaitlist(valid)).toEqual({
      ok: true,
      entry: { email: "owner@agency-example.com", agency: "Example Agency", clients: 12, website: "agency-example.com" },
    });
  });

  it("allows an empty website and a number for clients", () => {
    expect(parseWaitlist({ ...valid, website: "", clients: 0 })).toMatchObject({ ok: true, entry: { website: null, clients: 0 } });
  });

  it("reports every invalid field", () => {
    const parsed = parseWaitlist({ email: "no-at-sign", agency: "", clients: "2.5", website: "not a site" });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(Object.keys(parsed.errors).sort()).toEqual(["agency", "clients", "email", "website"]);
    expect(parseWaitlist({ ...valid, clients: "-1" }).ok).toBe(false);
    expect(parseWaitlist({ ...valid, agency: "x".repeat(121) }).ok).toBe(false);
    expect(parseWaitlist(null).ok).toBe(false);
  });
});

describe("POST /api/waitlist logic", () => {
  it("needs a Turnstile token for the waitlist action", async () => {
    // A token issued for the check form is not accepted here
    const result = await startWaitlist(valid, headersFor("203.0.113.1"), { env: baseEnv, fetch: passCheck().fetch });
    expect(result).toMatchObject({ status: 403 });
    expect(await query("select id from waitlist")).toHaveLength(0);
  });

  it("stores an entry with a hashed IP", async () => {
    const result = await startWaitlist(valid, headersFor("203.0.113.1"), { env: baseEnv, fetch: passWaitlist().fetch });
    expect(result).toEqual({ status: 200, body: { ok: true } });
    const rows = await query<{ email: string; ip_hash: string; clients: number }>("select email, ip_hash, clients from waitlist");
    expect(rows).toEqual([{ email: "owner@agency-example.com", ip_hash: expect.stringMatching(/^[0-9a-f]{64}$/), clients: 12 }]);
  });

  it("answers the same for a known address, also in other letter case, so nobody can find out who signed up", async () => {
    await startWaitlist(valid, headersFor("203.0.113.1"), { env: baseEnv, fetch: passWaitlist().fetch });
    const again = await startWaitlist({ ...valid, email: "OWNER@agency-example.com", agency: "Other" }, headersFor("203.0.113.2"), {
      env: baseEnv,
      fetch: passWaitlist().fetch,
    });
    expect(again).toEqual({ status: 200, body: { ok: true } });
    expect(await query("select agency from waitlist")).toEqual([{ agency: "Example Agency" }]);
  });

  it("takes at most 3 new entries per visitor and day", async () => {
    const send = (n: number, ip = "203.0.113.9", now = new Date("2026-12-01T10:00:00Z")) =>
      startWaitlist({ ...valid, email: `owner${n}@agency-example.com` }, headersFor(ip), { env: baseEnv, fetch: passWaitlist().fetch, now });
    for (const n of [1, 2, 3]) expect((await send(n)).status).toBe(200);
    expect(await send(4)).toMatchObject({ status: 429, body: { error: "limit", message: WAITLIST_LIMIT_MESSAGE } });
    expect(await query("select id from waitlist")).toHaveLength(3);
    // Another visitor, and the next day, are not affected
    expect((await send(5, "203.0.113.10")).status).toBe(200);
    expect((await send(6, "203.0.113.9", new Date("2026-12-02T10:00:00Z"))).status).toBe(200);
    expect(WAITLIST_PER_IP_PER_DAY).toBe(3);
  });

  it("returns field errors", async () => {
    const result = await startWaitlist({ ...valid, email: "x" }, headersFor("203.0.113.1"), { env: baseEnv, fetch: passWaitlist().fetch });
    expect(result).toMatchObject({ status: 400, body: { error: "invalid_fields", fields: { email: expect.any(String) } } });
  });
});
