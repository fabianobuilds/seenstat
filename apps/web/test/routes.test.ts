import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const pending: Promise<unknown>[] = [];
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: (task: () => unknown) => void pending.push(Promise.resolve().then(task)) };
});
// No real DNS in tests
vi.mock("@/lib/domain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/domain")>();
  const { publicResolver } = await import("./helpers");
  return { ...actual, systemResolver: () => publicResolver };
});

import { GET } from "@/app/api/check/[id]/route";
import { POST as postCheck } from "@/app/api/check/route";
import { POST as postWaitlist } from "@/app/api/waitlist/route";
import { closeDb } from "@/lib/db";
import { resetDb } from "./helpers";

function request(url: string, body: unknown, ip = "203.0.113.50") {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("SEENSTAT_FAKE_ENGINE", "1");
  vi.stubEnv("SEENSTAT_FAKE_DELAY_MS", "0");
  vi.stubEnv("TURNSTILE_SECRET", "test-secret");
  vi.stubEnv("TURNSTILE_HOSTNAMES", "seenstat.test");
  vi.stubEnv("OPENROUTER_API_KEY", "");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const action = new URLSearchParams(String(init?.body)).get("response") === "waitlist-token" ? "waitlist" : "check";
      return Response.json({ success: true, action, hostname: "seenstat.test" });
    }),
  );
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeDb();
});

describe("API routes", () => {
  it("POST /api/check starts a run after the response, GET /api/check/[id] shows progress and result", async () => {
    const response = await postCheck(request("http://localhost/api/check", { domain: "example.com", turnstileToken: "tok" }));
    expect(response.status).toBe(202);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { id } = (await response.json()) as { id: string };
    expect(pending).toHaveLength(1);
    await Promise.all(pending);

    const view = await GET(new Request(`http://localhost/api/check/${id}`), { params: Promise.resolve({ id }) });
    expect(view.status).toBe(200);
    const body = (await view.json()) as { status: string; fake: boolean; result: { nextSteps: unknown[] } };
    expect(body).toMatchObject({ status: "done", fake: true });
    expect(body.result.nextSteps).toHaveLength(4);
  });

  it("GET /api/check/[id] answers 404 for unknown checks", async () => {
    const response = await GET(new Request("http://localhost/api/check/nope"), { params: Promise.resolve({ id: "nope" }) });
    expect(response.status).toBe(404);
  });

  it("refuses bodies that are not JSON or too large", async () => {
    expect((await postCheck(request("http://localhost/api/check", "not json"))).status).toBe(400);
    expect((await postCheck(request("http://localhost/api/check", { domain: "x".repeat(20_000) }))).status).toBe(400);
  });

  it("POST /api/waitlist stores an entry", async () => {
    const response = await postWaitlist(
      request("http://localhost/api/waitlist", { email: "a@agency-example.com", agency: "Agency", clients: 3, turnstileToken: "waitlist-token" }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});
