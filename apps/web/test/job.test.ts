import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@seenstat/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@seenstat/core")>()),
  suggestQuestions: vi.fn(),
  runCheck: vi.fn(),
}));

import * as core from "@seenstat/core";
import { getCheck } from "@/lib/checks";
import { closeDb, queryOne } from "@/lib/db";
import { runCheckJob } from "@/lib/job";
import { ANSWER_MAX_TOKENS, CHECK_CONCURRENCY, QUESTIONS_BUDGET_USD, QUESTIONS_FAILURE_USD, RESERVED_COST_USD } from "@/lib/limits";
import { startCheck } from "@/lib/start-check";
import { toCheckView } from "@/lib/view";
import { fakeEnv, headersFor, passCheck, publicResolver, realEnv, resetDb, sampleResult } from "./helpers";

const suggestQuestions = vi.mocked(core.suggestQuestions);
const runCheck = vi.mocked(core.runCheck);

async function created(domain: string, env = realEnv): Promise<string> {
  const result = await startCheck({ domain, turnstileToken: "tok" }, headersFor("203.0.113.1"), {
    env,
    resolver: publicResolver,
    fetch: passCheck().fetch,
    schedule: () => {},
  });
  expect(result.status).toBe(202);
  return result.body.id as string;
}

beforeEach(async () => {
  await resetDb();
  suggestQuestions.mockReset();
  runCheck.mockReset();
});
afterAll(closeDb);

describe("runCheckJob with the core", () => {
  it("asks 4 questions, runs the cheap tier on the four AIs once with a budget of 0.90 and stores result and cost", async () => {
    const id = await created("example.com");
    suggestQuestions.mockResolvedValue({
      brand: "Example",
      brandTerms: ["Example"],
      category: "examples",
      country: "US",
      language: "en",
      questions: ["q1", "q2", "q3", "q4"],
      costUsd: 0.01,
    });
    runCheck.mockImplementation(async (_input, options) => {
      options.onProgress?.({ type: "planned", done: 0, total: 16, costUsd: 0 });
      options.onProgress?.({ type: "answer", done: 8, total: 16, costUsd: 0.15 });
      return sampleResult("example.com", { costUsd: 0.3, mentionedEvery: 4 });
    });

    await runCheckJob(id, { env: realEnv });

    expect(suggestQuestions).toHaveBeenCalledWith(
      expect.objectContaining({ domain: "example.com", count: 4 }),
      expect.objectContaining({ openrouterKey: "sk-or-v1-test-key-never-used" }),
    );
    const [input, options] = runCheck.mock.calls[0]!;
    expect(input).toMatchObject({
      domain: "example.com",
      tier: "cheap",
      runs: 1,
      budgetUsd: 0.9,
      engines: ["chatgpt", "claude", "gemini", "perplexity"],
      questions: ["q1", "q2", "q3", "q4"],
      brandTerms: ["Example"],
    });
    expect(options.openrouterKey).toBe("sk-or-v1-test-key-never-used");
    // Fewer requests at once and shorter answers cap what one check can cost
    expect(options).toMatchObject({ concurrency: 4, maxTokens: 2500 });
    expect([CHECK_CONCURRENCY, ANSWER_MAX_TOKENS]).toEqual([4, 2500]);

    const row = await queryOne<{ status: string; cost_usd: number }>("select status, cost_usd from checks where id = $1", [id]);
    expect(row).toMatchObject({ status: "done" });
    expect(row!.cost_usd).toBeCloseTo(0.31);

    const view = toCheckView((await getCheck(id))!);
    expect(view.fake).toBe(false);
    expect(view.progress).toEqual({ stage: "done", done: 16, total: 16 });
    expect(view.result!.overall.mentioned).toMatchObject({ hits: 4, total: 16 });
    expect(view.result!.engines.map((e) => e.engine)).toEqual(["chatgpt", "claude", "gemini", "perplexity"]);
    expect(view.result!.competitors[0]).toEqual({ key: "rival.example", count: 16, domain: null });
    expect(view.result!.competitorMethod).toBe("domains");
    expect(view.result!.competitorsTitle).toBe("Websites also named");
    expect(view.result!.nextSteps).toHaveLength(3);
    // Every answer is readable, grouped by question, the AIs in fixed order
    expect(view.result!.answers.map((q) => q.question)).toEqual(["q1", "q2", "q3", "q4"]);
    expect(view.result!.answers[0]!.answers.map((a) => a.label)).toEqual(["ChatGPT", "Claude", "Gemini", "Perplexity"]);
    expect(view.result!.answers[0]!.answers[0]).toMatchObject({ text: "answer", sources: [{ domain: "reviews.example" }] });
    // Costs and durations stay in the database
    expect(JSON.stringify(view)).not.toContain("costUsd");
    expect(JSON.stringify(view)).not.toContain("durationMs");
  });

  it("stores the answers compact: long texts cut and marked, every source with its title up to a guard of 60", async () => {
    const id = await created("example.com");
    suggestQuestions.mockResolvedValue({ brand: "E", brandTerms: ["E"], category: "c", country: "US", language: "en", questions: ["q1"], costUsd: 0 });
    const result = sampleResult("example.com");
    result.answers[0] = {
      ...result.answers[0]!,
      text: "word ".repeat(5000),
      sources: Array.from({ length: 70 }, (_, i) => ({
        url: `https://site${i}.example/page`,
        domain: `site${i}.example`,
        title: `Title ${i} `.repeat(40),
        redirectedFrom: "https://redirect.example/x",
      })),
    };
    runCheck.mockResolvedValue(result);
    await runCheckJob(id, { env: realEnv });
    const row = await queryOne<{ result: { answers: { text?: string; sources: Record<string, unknown>[] }[] } }>(
      "select result from checks where id = $1",
      [id],
    );
    const stored = row!.result.answers[0]!;
    expect(stored.text!.length).toBeLessThan(12_100);
    expect(stored.text).toContain("[Shortened");
    // Every source the core gives (at most 40) is kept, so every count on the page can be checked; 60 only guards against abuse
    expect(stored.sources).toHaveLength(60);
    // A source without a number from the core gets none: never its place in the list (round 5, footnotes)
    expect(stored.sources[39]).toMatchObject({ url: "https://site39.example/page" });
    expect(stored.sources.every((s) => !("index" in s))).toBe(true);
    expect(stored.sources[0]).not.toHaveProperty("redirectedFrom");
    // The stored result says its numbers come from the core only
    expect((row!.result as { sourceNumbers?: string }).sourceNumbers).toBe("index");
    expect(String(stored.sources[0]!.title).length).toBeLessThanOrEqual(160);
    // Short answers stay whole
    expect(row!.result.answers[1]!.text).toBe("answer");
  });

  it("marks the check failed while writing the questions, counts only that step and never logs key material", async () => {
    const id = await created("example.com");
    suggestQuestions.mockRejectedValue(new Error("upstream said: invalid key sk-or-v1-abcdef1234567890"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await runCheckJob(id, { env: realEnv });
    const row = await queryOne<{ status: string; error: string; cost_usd: number }>("select status, error, cost_usd from checks where id = $1", [id]);
    expect(row).toMatchObject({ status: "failed", error: "engine_error" });
    // No answer was requested: at most the cap of the question step, not the worst case of the whole check
    expect(row!.cost_usd).toBeCloseTo(QUESTIONS_FAILURE_USD);
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).not.toContain("sk-or-v1-abcdef1234567890");
    expect(logged).toContain("[key]");
    log.mockRestore();
    expect(toCheckView((await getCheck(id))!).error).toMatchObject({ code: "engine_error" });
  });

  it("counts the cost the core reports for a failed question step (QuestionsError)", async () => {
    const id = await created("example.com");
    suggestQuestions.mockRejectedValue(new core.QuestionsError("no usable questions", "no_questions", 0.004));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await runCheckJob(id, { env: realEnv });
    log.mockRestore();
    const row = await queryOne<{ status: string; error: string; cost_usd: number }>("select status, error, cost_usd from checks where id = $1", [id]);
    expect(row!.status).toBe("failed");
    // Caused by the website: stored as questions_failed, which locks the site for 24 hours
    expect(row!.error).toBe("questions_failed");
    expect(row!.cost_usd).toBeCloseTo(0.004);
    expect(QUESTIONS_FAILURE_USD).toBeCloseTo(QUESTIONS_BUDGET_USD);
  });

  it("stores an unreadable homepage under its own code, free of cost", async () => {
    const id = await created("example.com");
    suggestQuestions.mockRejectedValue(new core.QuestionsError("The homepage could not be read.", "no_page", 0));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await runCheckJob(id, { env: realEnv });
    log.mockRestore();
    const row = await queryOne<{ status: string; error: string; cost_usd: number }>("select status, error, cost_usd from checks where id = $1", [id]);
    expect(row).toMatchObject({ status: "failed", error: "page_unreadable" });
    expect(row!.cost_usd).toBe(0);
    expect(toCheckView((await getCheck(id))!).error?.message).toMatch(/could not read the homepage/);
  });

  it("keeps the worst case reserved when the run breaks off after answers were requested", async () => {
    const id = await created("example.com");
    suggestQuestions.mockResolvedValue({ brand: "E", brandTerms: ["E"], category: "c", country: "US", language: "en", questions: ["q1"], costUsd: 0.01 });
    runCheck.mockRejectedValue(new Error("network down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await runCheckJob(id, { env: realEnv });
    log.mockRestore();
    const row = await queryOne<{ cost_usd: number }>("select cost_usd from checks where id = $1", [id]);
    expect(row!.cost_usd).toBeCloseTo(RESERVED_COST_USD);
  });

  it("shows the questions and the progress of each AI while the AIs answer, and keeps city and homepage title", async () => {
    const id = await created("example.com");
    suggestQuestions.mockResolvedValue({
      brand: "E",
      brandTerms: ["E"],
      category: "c",
      city: "Bern",
      country: "CH",
      language: "de",
      questions: ["q1", "q2"],
      costUsd: 0,
      site: { title: "Meine Webseite!", defaultTitle: true },
    });
    let seen: unknown = null;
    runCheck.mockImplementation(async (_input, options) => {
      const result = sampleResult("example.com");
      options.onProgress?.({ type: "planned", done: 0, total: 8, costUsd: 0 });
      options.onProgress?.({ type: "answer", done: 1, total: 8, costUsd: 0.01, answer: result.answers[1] });
      await new Promise((resolve) => setTimeout(resolve, 20));
      seen = toCheckView((await getCheck(id))!).progress;
      return result;
    });
    await runCheckJob(id, { env: realEnv });
    expect(seen).toMatchObject({
      stage: "answers",
      done: 1,
      total: 8,
      questions: ["q1", "q2"],
      engines: { chatgpt: { done: 0, total: 2 }, claude: { done: 1, total: 2 }, gemini: { done: 0, total: 2 } },
    });
    const stored = await queryOne<{ result: { questionsStep: unknown } }>("select result from checks where id = $1", [id]);
    // Without questionKinds from the core the kinds stay unknown
    expect(stored!.result.questionsStep).toEqual({ city: "Bern", site: { title: "Meine Webseite!", defaultTitle: true }, kinds: null, evidence: null });
  });

  it("keeps the kinds of the questions that were asked, in their order", async () => {
    const id = await created("example.com");
    suggestQuestions.mockResolvedValue({
      brand: "E",
      brandTerms: ["E"],
      category: "c",
      country: "US",
      language: "en",
      questions: ["q1", "q2", "q3", "q4", "q5"],
      questionKinds: ["general", "general", "specialty", "general", "specialty"],
      costUsd: 0,
    });
    runCheck.mockResolvedValue(sampleResult("example.com"));
    await runCheckJob(id, { env: realEnv });
    const stored = await queryOne<{ result: { questionsStep: { kinds: unknown } } }>("select result from checks where id = $1", [id]);
    // Four questions are asked, so four kinds are kept
    expect(stored!.result.questionsStep.kinds).toEqual(["general", "general", "specialty", "general"]);
  });

  it("reports a timeout as such", async () => {
    const id = await created("example.com");
    suggestQuestions.mockImplementation(
      (_input, options) =>
        new Promise((_resolve, reject) => {
          options.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await runCheckJob(id, { env: realEnv, timeoutMs: 20 });
    log.mockRestore();
    expect(await queryOne("select status, error from checks where id = $1", [id])).toMatchObject({ status: "failed", error: "timeout" });
  });

  it("does not start without an OpenRouter key and charges nothing", async () => {
    const id = await created("example.com");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await runCheckJob(id, { env: { ...realEnv, OPENROUTER_API_KEY: "" } });
    log.mockRestore();
    expect(suggestQuestions).not.toHaveBeenCalled();
    const row = await queryOne<{ status: string; error: string; cost_usd: number }>("select status, error, cost_usd from checks where id = $1", [id]);
    expect(row).toMatchObject({ status: "failed", error: "not_configured", cost_usd: 0 });
  });

  it("runs a check only once", async () => {
    const id = await created("example.com");
    suggestQuestions.mockResolvedValue({ brand: "E", brandTerms: ["E"], category: "c", country: "US", language: "en", questions: ["q"], costUsd: 0 });
    runCheck.mockResolvedValue(sampleResult("example.com"));
    await Promise.all([runCheckJob(id, { env: realEnv }), runCheckJob(id, { env: realEnv })]);
    expect(runCheck).toHaveBeenCalledTimes(1);
  });
});

describe("runCheckJob with the fake engine", () => {
  it("produces a marked example result without calling the core", async () => {
    const id = await created("example.com", fakeEnv);
    await runCheckJob(id, { env: fakeEnv });
    expect(suggestQuestions).not.toHaveBeenCalled();
    expect(runCheck).not.toHaveBeenCalled();
    const view = toCheckView((await getCheck(id))!);
    expect(view.status).toBe("done");
    expect(view.fake).toBe(true);
    expect(view.result!.overall.mentioned.total).toBe(16);
    expect(view.result!.engines).toHaveLength(4);
    // The fake engine fills the fields of a newer core: competitors by name with their web address
    expect(view.result!.competitorMethod).toBe("names");
    expect(view.result!.competitorsTitle).toBe("Also recommended");
    expect(view.result!.competitors.length).toBeGreaterThan(0);
    expect(view.result!.competitors.every((c) => c.domain?.endsWith(".test"))).toBe(true);
    expect([...view.result!.directories, ...view.result!.companies].every((s) => s.key.endsWith(".test"))).toBe(true);
    // The fake engine marks the kinds of its questions like the core: the verdict counts the general questions
    expect(view.result!.answers.map((q) => q.kind)).toEqual(["general", "general", "general", "specialty"]);
    expect(view.result!.verdictBasis).toBe("general");
    expect(view.result!.kindsLine).toMatch(/^General questions: named in \d+ of 12 answers\. Your specialty: \d of 4\.$/);
    // Readable example answers, clearly marked, with titled sources
    const answer = view.result!.answers[0]!.answers[0]!;
    expect(answer.text).toContain("Not a real AI answer");
    expect(answer.sources.length).toBeGreaterThan(0);
    // The fake engine fills the new fields too: numbers of the sources, a wrongly written address, the homepage title
    // Only Perplexity numbers its sources in the text, so only its sources carry numbers
    const all = view.result!.answers.flatMap((q) => q.answers);
    expect(all.filter((a) => a.engine === "perplexity").flatMap((a) => a.sources).every((s) => s.refs.length > 0)).toBe(true);
    expect(all.filter((a) => a.engine !== "perplexity").flatMap((a) => a.sources).every((s) => s.refs.length === 0)).toBe(true);
    // The name is in the text exactly where the example counts it as named, as the core would see it
    for (const a of view.result!.answers.flatMap((q) => q.answers)) {
      expect(core.termInText(a.text ?? "", ["Example"]), a.text ?? "").toBe(a.mentioned);
    }
    expect(view.result!.counted).toBe("An answer counts as naming you if it says \u201CExample\u201D or example.com");
    expect(view.result!.nextSteps.length).toBeGreaterThanOrEqual(1);
    expect(view.result!.nextSteps.length).toBeLessThanOrEqual(4);
    expect((await queryOne<{ cost_usd: number }>("select cost_usd from checks where id = $1", [id]))!.cost_usd).toBe(0);
  });
});
