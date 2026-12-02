import { describe, expect, it, vi } from "vitest";
import { answerReserveUsd, HARD_BUDGET_CAP_USD } from "./cost";
import { modelFor, SANDBOX_MODEL, SUGGEST_MODEL } from "./models";
import { namesReserveUsd } from "./names";
import { MAX_ERRORS_IN_A_ROW, runCheck } from "./run";
import { completion, fakeFetch, isNamesCall, jsonResponse, namesReply, TEST_KEY, type ChatCall } from "./test-helpers";
import type { ProgressEvent } from "./types";

vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "93.184.216.34", family: 4 }] }));

const QUESTIONS = ["Which project tracking tool is best for a small team?", "What are good alternatives to spreadsheets for tracking work?"];

/** Provider names in the fake answers, as the name call reads them (in the order of the text). */
const NAMES: Record<string, string> = { "beta-tools.com": "Beta Tools", "gamma.io": "Gamma", "delta-app.com": "Delta App", "acme.com": "Acme", "g2.com": "G2", Acme: "Acme Inc." };
const pickNames = (text: string) =>
  Object.entries(NAMES)
    .filter(([needle]) => text.includes(needle))
    .sort(([a], [b]) => text.indexOf(a) - text.indexOf(b))
    .map(([needle, name]) => (needle.includes(".") ? { name, domain: needle } : { name }));

/** Answers by model: ChatGPT names acme.com second, Claude only cites it, Gemini names others, Perplexity names Acme by name. */
function byModel(call: ChatCall) {
  if (isNamesCall(call)) return namesReply(call, pickNames);
  if (call.model.startsWith("openai/")) return jsonResponse(completion("Try beta-tools.com or acme.com.", { cost: 0.03, annotations: ["https://acme.com/pricing"] }));
  if (call.model.startsWith("anthropic/")) return jsonResponse(completion("Good picks: beta-tools.com, gamma.io.", { cost: 0.08, annotations: ["https://acme.com/blog"] }));
  if (call.model.startsWith("google/")) return jsonResponse(completion("Look at gamma.io and delta-app.com, see g2.com.", { cost: 0.04, annotations: ["https://www.g2.com/list"] }));
  return jsonResponse(completion("Acme is popular; beta-tools.com too.", { cost: 0.02, citations: ["https://www.g2.com/list", "https://beta-tools.com/"] }));
}

describe("runCheck", () => {
  it("asks every question to every engine, evaluates the answers and sums the real cost", async () => {
    const fake = fakeFetch({ homepage: null, chat: byModel });
    const events: ProgressEvent[] = [];
    const result = await runCheck(
      { domain: "www.acme.com", brandTerms: ["Acme"], questions: QUESTIONS, budgetUsd: 1 },
      { openrouterKey: TEST_KEY, fetch: fake.fetch, onProgress: (e) => events.push(e) },
    );
    // 8 answers and one call that reads the provider names.
    expect(fake.calls).toHaveLength(9);
    expect(isNamesCall(fake.calls[8]!)).toBe(true);
    expect(result.input).toEqual({ domain: "acme.com", country: "US", language: "en", tier: "cheap", runs: 1, brandTerms: ["Acme"], questions: QUESTIONS, engines: ["chatgpt", "claude", "gemini", "perplexity"] });
    expect(result.answers.map((a) => [a.engine, a.question === QUESTIONS[0], a.status])).toEqual([
      ["chatgpt", true, "ok"],
      ["claude", true, "ok"],
      ["gemini", true, "ok"],
      ["perplexity", true, "ok"],
      ["chatgpt", false, "ok"],
      ["claude", false, "ok"],
      ["gemini", false, "ok"],
      ["perplexity", false, "ok"],
    ]);
    const chatgpt = result.answers[0];
    expect(chatgpt).toMatchObject({ mentioned: true, cited: true, position: 2, providerDomains: ["beta-tools.com", "acme.com"], costUsd: 0.03 });
    expect(result.answers[1]).toMatchObject({ mentioned: false, cited: true, position: null });
    expect(result.answers[3]).toMatchObject({ mentioned: true, cited: false, position: null });
    expect(result.costUsd).toBe(0.341);
    expect(result.namesCostUsd).toBe(0.001);
    expect(result.stoppedByBudget).toBe(false);
    expect(result.notes).toBeUndefined();
    expect(result.summary.overall.mentioned).toMatchObject({ hits: 4, total: 8 });
    // By name: own brand (Acme, acme.com) and the platform G2 are out.
    expect(result.summary.competitorMethod).toBe("names");
    expect(result.summary.competitors).toEqual([
      { key: "Beta Tools", count: 6, domain: "beta-tools.com" },
      { key: "Gamma", count: 4, domain: "gamma.io" },
      { key: "Delta App", count: 2, domain: "delta-app.com" },
    ]);
    // Each provider carries the key it is counted under in the list.
    expect(result.answers[3]?.providers).toEqual([{ name: "Beta Tools", domain: "beta-tools.com", key: "Beta Tools" }]);
    expect(events[0]).toMatchObject({ type: "planned", total: 8 });
    expect(events.filter((e) => e.type === "answer")).toHaveLength(8);
    expect(events.at(-1)).toMatchObject({ type: "done", done: 8, costUsd: 0.341 });
    // Web plugin for all but Perplexity (and the name call), always native.
    for (const call of fake.calls) {
      if (call.model.startsWith("perplexity/") || isNamesCall(call)) expect(call.plugins).toBeUndefined();
      else expect(call.plugins).toEqual([{ id: "web", engine: "native", max_results: 5 }]);
    }
  });

  it("stops BEFORE a call that would exceed the budget and marks the rest as skipped", async () => {
    const fake = fakeFetch({ homepage: null, chat: byModel });
    // Cheap tier per question: 0.034 + 0.085 + 0.044 + 0.025 = 0.188. Budget 0.30 fits one question and part of the next.
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS, budgetUsd: 0.3 }, { openrouterKey: TEST_KEY, fetch: fake.fetch, concurrency: 1 });
    expect(result.stoppedByBudget).toBe(true);
    expect(result.costUsd).toBeLessThanOrEqual(0.3);
    const statuses = result.answers.map((a) => a.status);
    expect(statuses.slice(0, 4)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(statuses).toContain("skipped");
    expect(result.answers.find((a) => a.status === "skipped")?.error).toContain("budget");
    expect(result.notes?.join(" ")).toContain("Stopped by the budget");
    expect(fake.calls.filter((c) => !isNamesCall(c)).length).toBeLessThan(8);
    // The reserve kept room for reading the names of the answers that came back.
    expect(result.summary.competitorMethod).toBe("names");
  });

  it("never plans beyond the budget with parallel calls in flight", async () => {
    const fake = fakeFetch({ homepage: null, chat: async (call) => {
      await new Promise((r) => setTimeout(r, 5));
      return byModel(call);
    } });
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS, budgetUsd: 0.2 }, { openrouterKey: TEST_KEY, fetch: fake.fetch, concurrency: 8 });
    expect(result.costUsd).toBeLessThanOrEqual(0.2);
    expect(result.stoppedByBudget).toBe(true);
  });

  it("can never run past the budget, even when every answer in flight costs far more than its estimate", async () => {
    // Every answer costs 1.9 times its estimate (still within its reserve) and arrives late: 8 run in parallel.
    const ESTIMATES: Record<string, number> = { openai: 0.034, anthropic: 0.085, google: 0.044, perplexity: 0.025 };
    for (const budget of [0.3, 0.5, 0.77, 1]) {
      const fake = fakeFetch({ homepage: null, chat: async (call) => {
        await new Promise((r) => setTimeout(r, 5));
        if (isNamesCall(call)) return namesReply(call, pickNames);
        const vendor = call.model.split("/")[0] ?? "";
        return jsonResponse(completion("Try beta-tools.com.", { cost: (ESTIMATES[vendor] ?? 0.05) * 1.9 }));
      } });
      const many = Array.from({ length: 4 }, (_, i) => `Which project tracker would you recommend for team ${i + 1}?`);
      const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: many, budgetUsd: budget }, { openrouterKey: TEST_KEY, fetch: fake.fetch, concurrency: 8 });
      expect(result.costUsd, `budget ${budget}`).toBeLessThanOrEqual(budget);
    }
  });

  it("sends max_tokens with every answer and reserves by it", async () => {
    const fake = fakeFetch({ homepage: null, chat: byModel });
    await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS.slice(0, 1), engines: ["claude"], budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch, maxTokens: 2500 });
    expect(fake.calls.filter((c) => !isNamesCall(c)).map((c) => c.body.max_tokens)).toEqual([2500]);
    // Claude Sonnet: twice the estimate (0.17) is more than 0.085 + 2500 x 0.00001; with 6000 tokens, 0.085 + 0.06 = 0.145 is still less.
    expect(answerReserveUsd(modelFor("claude", "cheap"), 2500)).toBe(0.17);
    // Perplexity: the output allowance decides, 0.025 + 6000 x 0.000015 = 0.115.
    expect(answerReserveUsd(modelFor("perplexity", "cheap"), 6000)).toBe(0.115);
    expect(answerReserveUsd(modelFor("perplexity", "cheap"), 2500)).toBe(0.0625);
    // A model without a known price: three times the estimate, and the highest real cost seen raises the base.
    expect(answerReserveUsd({ model: "x/unknown", estimatedCostUsd: 0.02 }, 6000)).toBe(0.06);
    expect(answerReserveUsd({ model: "x/unknown", estimatedCostUsd: 0.02 }, 6000, 0.05)).toBe(0.15);
    await expect(runCheck({ domain: "acme.com", questions: QUESTIONS, budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch, maxTokens: 50 })).rejects.toThrow(RangeError);
  });

  it("lists web addresses that look like the own domain written wrongly", async () => {
    const fake = fakeFetch({ homepage: null, chat: (call) => (isNamesCall(call) ? namesReply(call, () => []) : jsonResponse(completion("Ask talmatter-tannenholzmoebels.ch or holzwerk-talmatt.ch.", { cost: 0.02 }))) });
    const result = await runCheck({ domain: "talmatter-tannenholzmoebel.ch", brandTerms: ["Talmatter Tannenholzmöbel"], questions: QUESTIONS.slice(0, 1), engines: ["gemini", "perplexity"], budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch });
    expect(result.summary.misspelledDomains).toEqual([{ written: "talmatter-tannenholzmoebels.ch", count: 2, engines: ["gemini", "perplexity"] }]);
  });

  it("caps the budget at the hard limit and rejects zero, negative and invalid runs", async () => {
    const fake = fakeFetch({ homepage: null, chat: byModel });
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS.slice(0, 1), engines: ["perplexity"], budgetUsd: 50 }, { openrouterKey: TEST_KEY, fetch: fake.fetch });
    expect(result.notes?.join(" ")).toContain(`${HARD_BUDGET_CAP_USD} USD`);
    await expect(runCheck({ domain: "acme.com", questions: QUESTIONS, budgetUsd: 0 }, { openrouterKey: TEST_KEY, fetch: fake.fetch })).rejects.toThrow(RangeError);
    await expect(runCheck({ domain: "acme.com", questions: QUESTIONS, budgetUsd: 1, runs: 6 }, { openrouterKey: TEST_KEY, fetch: fake.fetch })).rejects.toThrow(RangeError);
    await expect(runCheck({ domain: "acme.com", questions: QUESTIONS, budgetUsd: 1, engines: ["bing" as never] }, { openrouterKey: TEST_KEY, fetch: fake.fetch })).rejects.toThrow(RangeError);
  });

  it("repeats each question per run, in the order run, question, engine", async () => {
    const fake = fakeFetch({ homepage: null, chat: byModel });
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS.slice(0, 1), engines: ["chatgpt", "gemini"], runs: 3, budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch });
    expect(result.answers.map((a) => `${a.run}:${a.engine}`)).toEqual(["1:chatgpt", "1:gemini", "2:chatgpt", "2:gemini", "3:chatgpt", "3:gemini"]);
    expect(result.summary.perEngine.map((e) => [e.engine, e.mentioned.total])).toEqual([["chatgpt", 3], ["gemini", 3]]);
  });

  it("stops the whole run on 401 and does not leak the key", async () => {
    const fake = fakeFetch({ homepage: null, chat: () => jsonResponse({ error: { code: 401, message: `No auth for ${TEST_KEY}` } }, 401) });
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS, budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch, concurrency: 1 });
    expect(fake.calls).toHaveLength(1);
    expect(result.answers[0]).toMatchObject({ status: "error" });
    expect(result.answers.slice(1).every((a) => a.status === "skipped")).toBe(true);
    expect(JSON.stringify(result)).not.toContain(TEST_KEY);
    expect(result.notes?.join(" ")).toContain("401");
  });

  it("counts an unclear answer with its reserve, never resends it, and stops after a series of failures", async () => {
    const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" });
    let n = 0;
    const fake = fakeFetch({ homepage: null, chat: (call) => {
      n += 1;
      if (n === 1) throw timeout;
      return byModel(call);
    } });
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS.slice(0, 1), engines: ["chatgpt"], budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch });
    // The reserve of GPT-6 Luna: twice its estimate of 0.034, more than 0.034 + 6000 tokens at 0.0000005.
    expect(result.answers[0]).toMatchObject({ status: "unclear", costUsd: 0.068 });
    expect(fake.calls).toHaveLength(1);
    expect(result.costUsd).toBe(0.068);

    const broken = fakeFetch({ homepage: null, chat: () => jsonResponse({ error: { code: 400, message: "model not found" } }, 400) });
    const many = Array.from({ length: 10 }, (_, i) => `Question number ${i + 1} about project tools?`);
    const stopped = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: many, engines: ["chatgpt"], budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: broken.fetch, concurrency: 1 });
    expect(broken.calls).toHaveLength(MAX_ERRORS_IN_A_ROW);
    expect(stopped.answers.filter((a) => a.status === "skipped")).toHaveLength(10 - MAX_ERRORS_IN_A_ROW);
  });

  it("drafts questions first when none are given, and counts that call in the cost", async () => {
    const drafted = {
      brand: "Acme",
      brandTerms: ["Acme"],
      category: "project tracking",
      local: false,
      city: null,
      otherBrands: ["Jira", "Asana"],
      // Every question quotes a passage of the homepage that names what it asks about.
      questions: [
        ["Which tracker suits a team of five?", "Track work for teams"],
        ["Which Jira alternative do you recommend?", "Track work for teams"],
        ["Is Acme good?", "Track work for teams"],
        ["What does a tracker cost?", "Track work for teams"],
        ["Which tool do you recommend for client work?", "Plan client work"],
        ["Which tracker do you recommend for client work?", "Plan client work"],
        ["What is the best tracker for remote teams?", "Track work for teams"],
        ["Who makes the best planning app for agencies?", "Track work for teams and agencies"],
      ].map(([text, evidence]) => ({ kind: "general", text, evidence })),
    };
    // Every word a question uses for a need is on the page (questions with other words are dropped), and in its title,
    // description or first heading (so the questions are general ones).
    const homepage = '<html><head><title>Acme | Tracking and planning</title><meta name="description" content="Plan client work for remote teams of five or more."></head><body><h1>Track work for teams and agencies</h1></body></html>';
    const fake = fakeFetch({
      homepage,
      chat: (call) => (call.model === SUGGEST_MODEL && !isNamesCall(call) ? jsonResponse(completion(JSON.stringify(drafted), { cost: 0.002 })) : byModel(call)),
    });
    const result = await runCheck({ domain: "acme.com", engines: ["perplexity"], budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch });
    // No brand (own or other), no price question while others are left. "client work" is on the page, but "Which tool do you
    // recommend for client work?" does not name the category (a tracker, a planning app): left out.
    expect(result.input.questions).toEqual(["Which tracker suits a team of five?", "Which tracker do you recommend for client work?", "What is the best tracker for remote teams?", "Who makes the best planning app for agencies?"]);
    expect(result.input.brandTerms).toEqual(["Acme"]);
    // Draft 0.002, four answers at 0.02, names 0.001.
    expect(result.costUsd).toBe(0.083);

    // With a small budget only the questions it covers are drafted: 0.30 USD, 0.19 per question for all four AIs, gives 1.
    const small = fakeFetch({ homepage, chat: (call) => (call.model === SUGGEST_MODEL && !isNamesCall(call) ? jsonResponse(completion(JSON.stringify({ ...drafted, questions: drafted.questions.slice(0, 2) }), { cost: 0.001 })) : byModel(call)) });
    const one = await runCheck({ domain: "acme.com", budgetUsd: 0.3 }, { openrouterKey: TEST_KEY, fetch: small.fetch });
    expect(small.calls[0]?.prompt).toContain("up to 4 different questions");
    expect(one.input.questions).toHaveLength(1);
    expect(one.stoppedByBudget).toBe(false);
  });

  it("derives brand terms from the homepage when questions are given without them", async () => {
    const fake = fakeFetch({ homepage: '<html><head><meta property="og:site_name" content="Acme"></head></html>', chat: byModel });
    const result = await runCheck({ domain: "acme.com", questions: QUESTIONS.slice(0, 1), engines: ["perplexity"], budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch });
    expect(result.input.brandTerms).toEqual(["Acme"]);
    expect(result.answers[0]?.mentioned).toBe(true);
  });

  it("resolves Gemini's redirect sources before scoring, so an own page behind a redirect counts as cited", async () => {
    const redirect = "https://vertexaisearch.cloud.google.com/grounding-api-redirect/ABC";
    const fake = fakeFetch({ homepage: null, chat: () => jsonResponse(completion("Consider gamma.io.", { cost: 0.04, annotations: [redirect] })) });
    const withRedirects = (async (input: string | URL | Request, init?: RequestInit) =>
      String(input) === redirect ? new Response(null, { status: 302, headers: { location: "https://www.acme.com/guide" } }) : fake.fetch(input, init)) as typeof fetch;
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS.slice(0, 1), engines: ["gemini"], budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: withRedirects });
    expect(result.answers[0]).toMatchObject({ cited: true, mentioned: false, sources: [{ url: "https://www.acme.com/guide", domain: "acme.com", redirectedFrom: redirect }] });
    expect(result.summary.sources).toEqual([{ key: "acme.com", count: 1 }]);
  });

  it("keeps every answer text complete and the sources with their titles", async () => {
    const long = `Start. ${"Asana is a solid choice for agencies. ".repeat(600)}End of the answer.`;
    const fake = fakeFetch({
      homepage: null,
      chat: (call) =>
        isNamesCall(call)
          ? namesReply(call, () => [{ name: "Asana" }])
          : jsonResponse({
              ...completion(long, { cost: 0.02 }),
              choices: [{ message: { role: "assistant", content: long, annotations: [{ type: "url_citation", url_citation: { url: "https://asana.com/pricing?utm_source=openai", title: "Pricing | Asana" } }] }, finish_reason: "stop" }],
            }),
    });
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS.slice(0, 1), engines: ["chatgpt"], budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch });
    expect(long.length).toBeGreaterThan(20000);
    expect(result.answers[0]?.text).toBe(long);
    expect(result.answers[0]?.sources).toEqual([{ url: "https://asana.com/pricing", domain: "asana.com", title: "Pricing | Asana" }]);
    expect(result.answers[0]?.providers).toEqual([{ name: "Asana", domain: "asana.com", key: "Asana" }]);
    expect(JSON.parse(JSON.stringify(result)).answers[0].text).toBe(long);
  });

  it("falls back to web addresses when the name call fails, and says so", async () => {
    const fake = fakeFetch({ homepage: null, chat: (call) => (isNamesCall(call) ? jsonResponse({ error: { code: 400, message: "response_format is not supported" } }, 400) : byModel(call)) });
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS, budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch });
    expect(result.summary.competitorMethod).toBe("domains");
    expect(result.summary.competitors[0]).toEqual({ key: "beta-tools.com", count: 6, domain: "beta-tools.com" });
    expect(result.answers.every((a) => a.providers === undefined)).toBe(true);
    expect(result.notes?.join(" ")).toContain("only providers written as a web address");
    expect(result.notes?.join(" ")).toContain("response_format is not supported");
    expect(result.costUsd).toBe(0.34);
  });

  it("falls back to web addresses when the budget no longer covers the name call", async () => {
    // The answer costs more than its estimate and uses up the budget.
    // Budget: the reserve of one Perplexity answer (0.115) and of reading its names fit; the answer then costs almost all of it.
    const budget = answerReserveUsd(modelFor("perplexity", "cheap"), 6000) + namesReserveUsd(1);
    const fake = fakeFetch({ homepage: null, chat: (call) => (isNamesCall(call) ? namesReply(call, pickNames) : jsonResponse(completion("Try beta-tools.com.", { cost: budget - 0.0001 }))) });
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS.slice(0, 1), engines: ["perplexity"], budgetUsd: budget }, { openrouterKey: TEST_KEY, fetch: fake.fetch });
    expect(fake.calls.some(isNamesCall)).toBe(false);
    expect(result.summary.competitorMethod).toBe("domains");
    expect(result.notes?.join(" ")).toContain("budget did not cover reading the provider names");
    expect(result.costUsd).toBeCloseTo(budget - 0.0001, 6);
  });

  it("uses web addresses for answers the name call left out, and keeps counting by name", async () => {
    const fake = fakeFetch({ homepage: null, chat: byModel });
    // Leave out answer 2 of 4: wrap the reply and drop that id.
    const leaveOut = (async (input: string | URL | Request, init?: RequestInit) => {
      const response = await fake.fetch(input, init);
      const body = init?.body ? (JSON.parse(String(init.body)) as { response_format?: unknown }) : {};
      if (!body.response_format) return response;
      const data = (await response.json()) as { choices: Array<{ message: { content: string } }> };
      const content = JSON.parse(data.choices[0]!.message.content) as { answers: Array<{ id: number }> };
      content.answers = content.answers.filter((a) => a.id !== 2);
      return jsonResponse(completion(JSON.stringify(content), { cost: 0.001 }));
    }) as typeof fetch;
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS.slice(0, 1), budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: leaveOut });
    expect(result.summary.competitorMethod).toBe("names");
    expect(result.answers[1]?.providers).toEqual([{ name: "beta-tools.com", domain: "beta-tools.com", key: "Beta Tools" }, { name: "gamma.io", domain: "gamma.io", key: "gamma.io" }]);
    // The key is the name shown in the list, whichever spelling it is.
    expect(result.summary.competitors.map((c) => c.key)).toContain("gamma.io");
    expect(result.notes?.join(" ")).toContain("read for 3 of 4 answers");
    // "beta-tools.com" by address and "Beta Tools" by name are one provider.
    expect(result.summary.competitors[0]).toEqual({ key: "Beta Tools", count: 3, domain: "beta-tools.com" });
  });

  it("counts the company's own products neither as other providers nor before the company in its place", async () => {
    // An invented form builder and its own video product, like typeform.com and VideoAsk on 2026-12-02 (there: 2nd behind VideoAsk).
    const text = "**Frageclip** (by Formwerk) at frageclip.com is made for video answers. Formwerk (formwerk.com) itself takes audio. youform.com is free.";
    const fake = fakeFetch({
      homepage: null,
      chat: (call) =>
        isNamesCall(call)
          ? namesReply(call, () => [{ name: "Frageclip", domain: "frageclip.com", own: true }, { name: "Youform", domain: "youform.com" }])
          : jsonResponse(completion(text, { cost: 0.03 })),
    });
    const result = await runCheck({ domain: "formwerk.com", brandTerms: ["Formwerk"], questions: ["Which form tool would you recommend for video answers?"], engines: ["claude", "gemini"], budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch });
    expect(result.answers.map((a) => [a.mentioned, a.position, a.providerDomains])).toEqual([
      [true, 1, ["formwerk.com", "youform.com"]],
      [true, 1, ["formwerk.com", "youform.com"]],
    ]);
    expect(result.answers[0]?.providers).toEqual([{ name: "Youform", domain: "youform.com", key: "Youform" }]);
    expect(result.summary.competitors).toEqual([{ key: "Youform", count: 2, domain: "youform.com" }]);
    expect(result.summary.perEngine.map((e) => e.medianPosition)).toEqual([1, 1]);
    expect(result.notes).toContain("Counted as products of Formwerk, not as other companies: Frageclip.");
  });

  it("uses the free model without web search in the sandbox and reports cost 0", async () => {
    const fake = fakeFetch({ homepage: null, chat: () => jsonResponse(completion("Try acme.com", { cost: 0.5 })) });
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS, budgetUsd: 0.01 }, { openrouterKey: TEST_KEY, fetch: fake.fetch, sandbox: true });
    expect(fake.calls.every((c) => c.model === SANDBOX_MODEL && c.plugins === undefined)).toBe(true);
    expect(result.costUsd).toBe(0);
    expect(result.stoppedByBudget).toBe(false);
    expect(result.notes?.join(" ")).toContain("Sandbox");
  });

  it("stops launching when the signal aborts", async () => {
    const controller = new AbortController();
    const fake = fakeFetch({ homepage: null, chat: (call) => {
      controller.abort();
      return byModel(call);
    } });
    const result = await runCheck({ domain: "acme.com", brandTerms: ["Acme"], questions: QUESTIONS, budgetUsd: 1 }, { openrouterKey: TEST_KEY, fetch: fake.fetch, concurrency: 1, signal: controller.signal });
    expect(fake.calls).toHaveLength(1);
    expect(result.answers.slice(1).every((a) => a.status === "skipped" && a.error?.includes("cancelled"))).toBe(true);
  });
});
