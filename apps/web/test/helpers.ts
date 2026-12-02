import type { Answer, CheckResult, Engine } from "@seenstat/core";
import { query } from "@/lib/db";
import type { Resolver } from "@/lib/domain";
import type { Env } from "@/lib/env";
import { summarizeAnswers } from "@/lib/stats";

export async function resetDb(): Promise<void> {
  await query("delete from checks");
  await query("delete from waitlist");
}

/** DNS answers per host name; everything else has no records. */
export function fakeResolver(records: Record<string, { v4?: string[]; v6?: string[] }>): Resolver {
  const noData = () => Object.assign(new Error("no data"), { code: "ENODATA" });
  return {
    resolve4: async (host) => {
      const found = records[host]?.v4;
      if (!found) throw noData();
      return found;
    },
    resolve6: async (host) => {
      const found = records[host]?.v6;
      if (!found) throw noData();
      return found;
    },
  };
}

/** Every domain resolves to one public address. */
export const publicResolver: Resolver = {
  resolve4: async () => ["93.184.215.14"],
  resolve6: async () => [],
};

/** A fetch that answers siteverify with the given body, and records the calls. */
export function siteverify(result: Record<string, unknown>, status = 200) {
  const calls: { url: string; body: URLSearchParams }[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: new URLSearchParams(String(init?.body ?? "")) });
    return new Response(JSON.stringify(result), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return { fetch: fn, calls };
}

export const passCheck = () => siteverify({ success: true, action: "check", hostname: "seenstat.test" });
export const passWaitlist = () => siteverify({ success: true, action: "waitlist", hostname: "seenstat.test" });

export const baseEnv: Env = {
  SEENSTAT_TEST: "1",
  // One reverse proxy in front, as on an own server: the client is the last entry of x-forwarded-for
  TRUST_PROXY: "1",
  TURNSTILE_SECRET: "test-secret",
  TURNSTILE_HOSTNAMES: "seenstat.test",
  IP_HASH_SALT: "test-salt",
};

export const fakeEnv: Env = { ...baseEnv, SEENSTAT_FAKE_ENGINE: "1", SEENSTAT_FAKE_DELAY_MS: "0" };
export const realEnv: Env = { ...baseEnv, OPENROUTER_API_KEY: "sk-or-v1-test-key-never-used" };

/** A request as the trusted proxy passes it on: whatever the visitor wrote first, then the address the proxy saw. */
export function headersFor(ip: string): Headers {
  return new Headers({ "x-forwarded-for": `198.51.100.250, ${ip}` });
}

/** A small real-looking CheckResult as the core would return it. */
export function sampleResult(domain: string, opts: { mentionedEvery?: number; costUsd?: number } = {}): CheckResult {
  const engines: Engine[] = ["chatgpt", "claude", "gemini", "perplexity"];
  const questions = ["q1", "q2", "q3", "q4"];
  const answers: Answer[] = [];
  let i = 0;
  for (const question of questions) {
    for (const engine of engines) {
      const mentioned = opts.mentionedEvery ? i % opts.mentionedEvery === 0 : false;
      answers.push({
        engine,
        model: `${engine}/model`,
        question,
        run: 1,
        status: "ok",
        text: "answer",
        mentioned,
        cited: false,
        position: mentioned ? 1 : null,
        providerDomains: mentioned ? [domain, "rival.example"] : ["rival.example", "other.example"],
        sources: [{ url: "https://reviews.example/a", domain: "reviews.example" }],
        costUsd: (opts.costUsd ?? 0.32) / 16,
        durationMs: 10,
      });
      i++;
    }
  }
  return {
    input: { domain, country: "CH", language: "en", tier: "cheap", runs: 1, brandTerms: [domain], questions, engines },
    answers,
    summary: summarizeAnswers(answers, domain),
    costUsd: opts.costUsd ?? 0.32,
    stoppedByBudget: false,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  };
}
