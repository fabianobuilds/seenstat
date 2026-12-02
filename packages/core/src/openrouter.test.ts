import { describe, expect, it, vi } from "vitest";
import { SANDBOX_MODEL } from "./models";
import { ANSWER_TIMEOUT_MS, costOf, fetchAnswer, OPENROUTER_BASE, OpenRouterUnclearError, requestBody, WEB_PLUGIN, withoutKey, type AnswerRequest, type ClientOptions } from "./openrouter";

// Client against a fake fetch. No network, no key, no money.

const KEY = "sk-or-v1-" + "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
type FetchFn = typeof fetch;

function setup(fetchFn: FetchFn, sandbox = false) {
  const wait = vi.fn<(ms: number) => Promise<void>>(async () => undefined);
  let clock = 1_000_000;
  const options: ClientOptions = { key: KEY, sandbox, fetch: fetchFn, wait, random: () => 0.5, now: () => (clock += 1500) };
  return { wait, options };
}

const request = (more: Partial<AnswerRequest> = {}): AnswerRequest => ({ model: "openai/gpt-6-luna", search: "plugin", prompt: "Which project tracking tool do you recommend for a small team?", ...more });

/** A good answer in the shape OpenRouter sends (OpenAI form of citations). */
const good = (more: Record<string, unknown> = {}) => ({
  id: "gen-1",
  model: "openai/gpt-6-luna-2026-10-01",
  choices: [
    {
      message: {
        role: "assistant",
        content: "Good options are https://acme.com/pricing and https://beta-tools.com, plus the list on https://www.g2.com/x.",
        annotations: [
          { type: "url_citation", url_citation: { url: "https://acme.com/pricing?utm_source=openai", title: "Acme Pricing", content: "…", start_index: 20, end_index: 44 } },
          { type: "url_citation", url_citation: { url: "https://beta-tools.com/", title: "Beta Tools", content: "…", start_index: 50, end_index: 76 } },
          { type: "url_citation", url_citation: { url: "https://acme.com/pricing", title: "Acme Pricing again", content: "…", start_index: 80, end_index: 90 } },
        ],
      },
      finish_reason: "stop",
    },
  ],
  usage: { prompt_tokens: 31234, completion_tokens: 512, total_tokens: 31746, cost: 0.0341 },
  ...more,
});

describe("request", () => {
  it("sends the agreed body: model without :online, native web plugin with max_results 5, headers, timeout signal", async () => {
    const fetchFn = vi.fn<FetchFn>(async () => json(good()));
    await fetchAnswer(request(), setup(fetchFn).options);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe(`${OPENROUTER_BASE}/chat/completions`);
    expect(init?.method).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(headers.get("x-title")).toBe("seenstat");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(init?.body))).toEqual({
      model: "openai/gpt-6-luna",
      messages: [{ role: "user", content: "Which project tracking tool do you recommend for a small team?" }],
      temperature: 0.7,
      max_tokens: 6000,
      plugins: [{ id: "web", engine: "native", max_results: 5 }],
    });
    expect(WEB_PLUGIN.engine).toBe("native");
  });

  it("attaches NO plugin for built-in search (Perplexity) and for no search", () => {
    const body = requestBody(request({ model: "perplexity/sonar-pro-search", search: "builtin" }), false);
    expect(body).not.toHaveProperty("plugins");
    expect(body.model).toBe("perplexity/sonar-pro-search");
    expect(requestBody(request({ search: "none" }), false)).not.toHaveProperty("plugins");
    expect(requestBody(request({ temperature: 0.2, maxTokens: 300 }), false)).toMatchObject({ temperature: 0.2, max_tokens: 300 });
  });

  it("sends how much the model may think only when asked, and never in the sandbox", () => {
    expect(requestBody(request({ search: "none", reasoning: { effort: "low" } }), false)).toMatchObject({ reasoning: { effort: "low" } });
    expect(requestBody(request({ search: "none" }), false)).not.toHaveProperty("reasoning");
    expect(requestBody(request({ search: "none", reasoning: { effort: "low" } }), true)).not.toHaveProperty("reasoning");
  });

  it("sends to the free model without plugin in the sandbox and reports cost 0, even if the response names a cost", async () => {
    const fetchFn = vi.fn<FetchFn>(async () => json(good({ model: SANDBOX_MODEL, usage: { prompt_tokens: 10, completion_tokens: 20, cost: 0.5 } })));
    const result = await fetchAnswer(request(), setup(fetchFn, true).options);
    const body = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(body.model).toBe(SANDBOX_MODEL);
    expect(body).not.toHaveProperty("plugins");
    expect(result).toMatchObject({ status: "ok", costUsd: 0 });
    expect(requestBody(request(), true, "other/free-model:free").model).toBe("other/free-model:free");
  });
});

describe("reading the response", () => {
  it("reads a good answer: text, sources without utm and duplicates, model version, tokens, cost, duration", async () => {
    const result = await fetchAnswer(request(), setup(vi.fn<FetchFn>(async () => json(good()))).options);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.text).toContain("Good options are");
    expect(result.sources).toEqual([
      { url: "https://acme.com/pricing", domain: "acme.com", title: "Acme Pricing" },
      { url: "https://beta-tools.com/", domain: "beta-tools.com", title: "Beta Tools" },
    ]);
    expect(result).toMatchObject({ modelVersion: "openai/gpt-6-luna-2026-10-01", tokensIn: 31234, tokensOut: 512, costUsd: 0.0341, finishReason: "stop" });
    expect(result.durationMs).toBeGreaterThan(0);
  });

  it("reads citations (Perplexity) and merges both forms, keeping the order", async () => {
    const perplexity = good({
      model: "perplexity/sonar-pro-search",
      citations: ["https://one.com/a", "https://acme.com/pricing", "https://two.com/b"],
      choices: [{ message: { role: "assistant", content: "Answer [1][2][3]", annotations: [{ type: "url_citation", url_citation: { url: "https://one.com/a", title: "One" } }] }, finish_reason: "stop" }],
    });
    const result = await fetchAnswer(request({ model: "perplexity/sonar-pro-search", search: "builtin" }), setup(vi.fn<FetchFn>(async () => json(perplexity))).options);
    expect(result.status === "ok" && result.sources.map((s) => [s.url, s.title])).toEqual([
      ["https://one.com/a", "One"],
      ["https://acme.com/pricing", null],
      ["https://two.com/b", null],
    ]);
    const onlyCitations = good({ citations: ["https://three.com/"], choices: [{ message: { content: "Text" } }] });
    const r2 = await fetchAnswer(request(), setup(vi.fn<FetchFn>(async () => json(onlyCitations))).options);
    expect(r2.status === "ok" && r2.sources.map((s) => s.domain)).toEqual(["three.com"]);
  });

  it("keeps the numbers Perplexity uses in its text: [13] is the 13th entry of citations[], also after duplicates", async () => {
    const urls = Array.from({ length: 13 }, (_, i) => `https://source-${i + 1}.com/page`);
    // Entry 5 repeats entry 2: the list has 12 sources, but [13] still points to source-13.
    urls[4] = urls[1] as string;
    const perplexity = good({
      model: "perplexity/sonar-pro-search",
      citations: urls,
      choices: [{ message: { role: "assistant", content: "See [2] and [13].", annotations: [{ type: "url_citation", url_citation: { url: "https://source-2.com/page", title: "Two" } }] }, finish_reason: "stop" }],
    });
    const result = await fetchAnswer(request({ model: "perplexity/sonar-pro-search", search: "builtin" }), setup(vi.fn<FetchFn>(async () => json(perplexity))).options);
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.sources).toHaveLength(12);
    expect(result.sources[0]).toEqual({ url: "https://source-2.com/page", domain: "source-2.com", title: "Two", index: 2 });
    expect(result.sources.find((s) => s.index === 13)?.domain).toBe("source-13.com");
    expect(result.sources.some((s) => s.index === 5)).toBe(false);

    // Without citations[] but with numbers in the text that skip one (Perplexity through OpenRouter today), an annotation's
    // position is its number; a repeated URL keeps its first number. More in footnotes.test.ts.
    const annotated = good({
      choices: [{ message: { role: "assistant", content: "One [1], three [3].", annotations: ["https://a.com/", "https://a.com/", "https://b.com/"].map((url) => ({ type: "url_citation", url_citation: { url, title: null, start_index: 0, end_index: 0 } })) }, finish_reason: "stop" }],
    });
    const r2 = await fetchAnswer(request({ model: "perplexity/sonar-pro-search", search: "builtin" }), setup(vi.fn<FetchFn>(async () => json(annotated))).options);
    expect(r2.status === "ok" && r2.sources.map((s) => [s.domain, s.index])).toEqual([["a.com", 1], ["b.com", 3]]);
    // No numbers in the text (ChatGPT links inline): no index.
    const plain = await fetchAnswer(request(), setup(vi.fn<FetchFn>(async () => json(good()))).options);
    expect(plain.status === "ok" && plain.sources.every((s) => s.index === undefined)).toBe(true);
  });

  it("reads text from a list of parts and reports missing tokens and cost as null", async () => {
    const body = { model: "x", choices: [{ message: { content: [{ type: "text", text: "Part one. " }, { type: "text", text: "Part two." }] } }] };
    const result = await fetchAnswer(request(), setup(vi.fn<FetchFn>(async () => json(body))).options);
    expect(result).toMatchObject({ status: "ok", text: "Part one. Part two.", tokensIn: null, tokensOut: null, costUsd: null, sources: [] });
  });

  it("treats HTTP 200 with ONLY error and no choices as an error, with code and the cost from the body, and does not repeat", async () => {
    const body = { error: { code: 502, message: "Provider returned error", metadata: { provider_name: "OpenAI" } }, usage: { prompt_tokens: 30000, completion_tokens: 0, cost: 0.012 } };
    const fetchFn = vi.fn<FetchFn>(async () => json(body, 200));
    const result = await fetchAnswer(request(), setup(fetchFn).options);
    expect(result).toMatchObject({ status: "error", code: 502, costUsd: 0.012 });
    expect(result.status === "error" && result.message).toContain("Provider returned error");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("treats an answer without text as an error and returns its cost (moderation charges the input)", async () => {
    const empty = good({ choices: [{ message: { content: "" }, finish_reason: "content_filter" }], usage: { prompt_tokens: 100, completion_tokens: 0, cost: 0.001 } });
    const result = await fetchAnswer(request(), setup(vi.fn<FetchFn>(async () => json(empty))).options);
    expect(result).toMatchObject({ status: "error", code: null, costUsd: 0.001 });
    expect(result.status === "error" && result.message).toContain("content_filter");
    expect(await fetchAnswer(request(), setup(vi.fn<FetchFn>(async () => json({ model: "x", choices: [] }))).options)).toMatchObject({ status: "error", costUsd: 0 });
  });
});

describe("cost", () => {
  it("adds the provider's own bill when the account uses BYOK, and only then", () => {
    const byok = { usage: { cost: 0, is_byok: true, cost_details: { upstream_inference_cost: 0.0213 } } };
    expect(costOf(byok, false)).toBe(0.0213);
    expect(costOf({ usage: { cost: 0.001, is_byok: true, cost_details: { upstream_inference_cost: 0.02 } } }, false)).toBeCloseTo(0.021, 9);
    expect(costOf({ usage: { cost: 0.034, is_byok: false, cost_details: { upstream_inference_cost: 0.034 } } }, false)).toBe(0.034);
    expect(costOf({ usage: { cost: 0.034 } }, false)).toBe(0.034);
    expect(costOf({ usage: {} }, false)).toBeNull();
    expect(costOf(byok, true)).toBe(0);
  });
});

describe("errors and repeats: paid calls never blindly", () => {
  it("reports 402, 401, 400 and 403 as errors with code and does not repeat", async () => {
    for (const [status, text] of [
      [402, "Insufficient credits"],
      [401, "Invalid API key"],
      [400, "Bad request"],
      [403, "Moderation flagged"],
    ] as const) {
      const fetchFn = vi.fn<FetchFn>(async () => json({ error: { code: status, message: text } }, status));
      const result = await fetchAnswer(request(), setup(fetchFn).options);
      expect(result, String(status)).toMatchObject({ status: "error", code: status, costUsd: 0 });
      expect(result.status === "error" && result.message).toContain(text);
      expect(fetchFn, String(status)).toHaveBeenCalledTimes(1);
    }
  });

  it("repeats 429 with exponential backoff and then returns the answer", async () => {
    const fetchFn = vi.fn<FetchFn>().mockResolvedValueOnce(json({ error: { code: 429, message: "Rate limited" } }, 429)).mockResolvedValueOnce(json(good()));
    const { options, wait } = setup(fetchFn);
    expect((await fetchAnswer(request(), options)).status).toBe("ok");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledWith(1000);
  });

  it("repeats 502, 503, 504 and 408 at most three times, then an error with code", async () => {
    for (const status of [502, 503, 504, 408]) {
      const fetchFn = vi.fn<FetchFn>(async () => json({ error: { code: status, message: "broken" } }, status));
      const { options, wait } = setup(fetchFn);
      const result = await fetchAnswer(request(), options);
      expect(result, String(status)).toMatchObject({ status: "error", code: status, costUsd: 0 });
      expect(result.status === "error" && result.message).toContain("Gave up after 4 attempts");
      expect(fetchFn, String(status)).toHaveBeenCalledTimes(4);
      expect(wait.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000, 4000]);
    }
  });

  it("gets the answer on the second try after a Gemini 504 without cost", async () => {
    const aborted = { error: { code: 504, message: "The operation was aborted", metadata: { provider_name: "Google", previous_errors: [{ code: 429, message: "Provider returned error" }] } } };
    const fetchFn = vi.fn<FetchFn>().mockResolvedValueOnce(json(aborted, 504)).mockResolvedValueOnce(json(good()));
    expect((await fetchAnswer(request(), setup(fetchFn).options)).status).toBe("ok");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("does NOT repeat a 504 or 429 whose error body names a cost: the provider charged", async () => {
    for (const status of [504, 429]) {
      const fetchFn = vi.fn<FetchFn>(async () => json({ error: { code: status, message: "x" }, usage: { cost: 0.02 } }, status));
      const result = await fetchAnswer(request(), setup(fetchFn).options);
      expect(result).toMatchObject({ status: "error", code: status, costUsd: 0.02 });
      expect(fetchFn).toHaveBeenCalledTimes(1);
    }
  });

  it("throws OpenRouterUnclearError on timeout and sends only ONCE", async () => {
    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    const fetchFn = vi.fn<FetchFn>().mockRejectedValue(timeout);
    await expect(fetchAnswer(request(), setup(fetchFn).options)).rejects.toBeInstanceOf(OpenRouterUnclearError);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(ANSWER_TIMEOUT_MS).toBe(240_000);
  });

  it("throws OpenRouterUnclearError when the connection breaks AFTER sending or the body is unreadable", async () => {
    const reset = Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
    await expect(fetchAnswer(request(), setup(vi.fn<FetchFn>().mockRejectedValue(reset)).options)).rejects.toBeInstanceOf(OpenRouterUnclearError);
    await expect(fetchAnswer(request(), setup(vi.fn<FetchFn>(async () => new Response("<html>no json</html>", { status: 200 }))).options)).rejects.toBeInstanceOf(OpenRouterUnclearError);
    const brokenBody = new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new Error("terminated"));
        },
      }),
      { status: 200 },
    );
    await expect(fetchAnswer(request(), setup(vi.fn<FetchFn>(async () => brokenBody)).options)).rejects.toBeInstanceOf(OpenRouterUnclearError);
  });

  it("repeats when the connection provably NEVER came about, and then gives up as an error", async () => {
    const noDns = Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
    const fetchFn = vi.fn<FetchFn>().mockRejectedValueOnce(noDns).mockResolvedValueOnce(json(good()));
    expect((await fetchAnswer(request(), setup(fetchFn).options)).status).toBe("ok");
    expect(fetchFn).toHaveBeenCalledTimes(2);

    const never = vi.fn<FetchFn>().mockRejectedValue(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }));
    expect(await fetchAnswer(request(), setup(never).options)).toMatchObject({ status: "error", code: null, costUsd: 0 });
    expect(never).toHaveBeenCalledTimes(4);
  });

  it("does not send when the signal is already aborted", async () => {
    const fetchFn = vi.fn<FetchFn>(async () => json(good()));
    const controller = new AbortController();
    controller.abort();
    const result = await fetchAnswer(request(), { ...setup(fetchFn).options, signal: controller.signal });
    expect(result).toMatchObject({ status: "error", costUsd: 0 });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("never lets the key into an error text: not from the network error, not from the error body", async () => {
    const network = new Error(`connect failed for Bearer ${KEY} at host`);
    const error = await fetchAnswer(request(), setup(vi.fn<FetchFn>().mockRejectedValue(network)).options).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OpenRouterUnclearError);
    expect((error as Error).message).not.toContain(KEY);
    expect((error as Error).message).not.toContain("sk-or-v1");

    const body = json({ error: { code: 401, message: `Key ${KEY} is invalid (Bearer ${KEY})` } }, 401);
    const result = await fetchAnswer(request(), setup(vi.fn<FetchFn>(async () => body)).options);
    expect(result.status === "error" && result.message).not.toContain("sk-or-v1");
    expect(result.status === "error" && result.message).toContain("[removed]");

    expect(withoutKey("x sk-or-v1-" + "abcdefghijklmnopqrstuvwxyz0123 y")).toBe("x [removed] y");
    expect(withoutKey("error with secret-1234", "secret-1234")).toBe("error with [removed]");
  });
});
