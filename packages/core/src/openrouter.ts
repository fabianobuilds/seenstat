// Lean OpenRouter client, no package. fetch, waiting, randomness and the clock are injectable, so tests run without network
// and without money.
//
// Four things differ from an ordinary client, all four because of money:
//   1. Even with HTTP 200 the body can carry ONLY `error` and no `choices`. The body is always checked.
//   2. A PAID call is repeated only when nothing was charged for sure: 408, 429, 502, 503, 504 without cost in the error body,
//      or a connection that never came about. A timeout or a dropped connection AFTER sending is "unclear"
//      (OpenRouterUnclearError): it may have been charged, so it is never sent again.
//   3. Binding is `usage.cost` of the answer (plus the provider's own bill when the account uses BYOK, see costOf). An error
//      body can name a cost too (moderation charges the input): it is returned.
//   4. The sandbox sends to a free model WITHOUT the web plugin and always reports cost 0. Web search costs money even on a
//      free model, so the sandbox never attaches it.
//
// Error texts NEVER contain the key: withoutKey() removes it in every form it could take.

import { sourcesFrom } from "./analyze";
import { footnoteNumbers } from "./footnotes";
import { SANDBOX_MODEL } from "./models";
import type { Source } from "./types";

export const OPENROUTER_BASE = "https://openrouter.ai/api/v1";
/** An answer with web search takes up to 40 seconds, sometimes minutes. After this it counts as "unclear". */
export const ANSWER_TIMEOUT_MS = 240_000;
/**
 * Thinking counts towards the tokens: with 1200, most answers stopped mid-sentence and later providers were missing.
 * Measured with 6000: every model ended with "stop", the longest answer used about 1'800 tokens.
 */
export const MAX_TOKENS = 6000;
/** Not 0: people do not get the same answer every time either. */
export const TEMPERATURE = 0.7;
export const DEFAULT_MAX_ATTEMPTS = 4;
/** The web plugin, ALWAYS with engine native: without it OpenRouter silently falls back to another search, a different measurement. */
export const WEB_PLUGIN = { id: "web", engine: "native", max_results: 5 } as const;

export class OpenRouterError extends Error {
  readonly code: number | null;
  constructor(message: string, code: number | null = null) {
    super(message);
    this.name = "OpenRouterError";
    this.code = code;
  }
}

/** Sent, but the answer never arrived (timeout, connection lost). Probably charged: do NOT repeat. */
export class OpenRouterUnclearError extends OpenRouterError {
  constructor(message: string) {
    super(message);
    this.name = "OpenRouterUnclearError";
  }
}

export interface ClientOptions {
  /** OpenRouter API key. Never logged, never part of an error message. */
  key: string;
  sandbox?: boolean;
  /** Free model for the sandbox, default SANDBOX_MODEL. */
  sandboxModel?: string;
  fetch?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Clock in milliseconds, for the duration of an answer. */
  now?: () => number;
  /** Timeout per answer, default ANSWER_TIMEOUT_MS. */
  timeoutMs?: number;
  /** Attempts in total, default 4 (one try and at most three repeats). */
  maxAttempts?: number;
  /** Cancels the call. Cancelled after sending counts as unclear. */
  signal?: AbortSignal;
}

const defaultWait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** With these codes the provider charged nothing and repeating is safe. A cost in the error body still blocks the repeat. */
const RETRYABLE = new Set([408, 429, 502, 503, 504]);
/** Network error codes where the request certainly NEVER reached the server. */
const NEVER_ARRIVED = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

const SECRET_PATTERNS: readonly RegExp[] = [
  /sk-or-v1-[A-Za-z0-9_-]+/g, // OpenRouter key
  /sk-[A-Za-z0-9_-]{20,}/g, // other provider keys
  /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, // JWT
];

/** Removes the key, and anything that looks like a secret, from a text; collapses it to one line of at most `max` characters. */
export function withoutKey(text: string, key: string | null = null, max = 400): string {
  let t = String(text);
  if (key && key.length >= 8) t = t.split(key).join("[removed]");
  for (const pattern of SECRET_PATTERNS) t = t.replace(pattern, "[removed]");
  t = t.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function waitMs(attempt: number, random: () => number): number {
  return Math.round(Math.min(20_000, 1000 * 2 ** (attempt - 1)) * (0.5 + random()));
}

function readNetworkError(error: unknown, key: string): { text: string; neverArrived: boolean; timeout: boolean } {
  const cause = error instanceof Error && typeof error.cause === "object" && error.cause !== null ? (error.cause as { code?: unknown }).code : undefined;
  const name = error instanceof Error ? error.name : "";
  const timeout = name === "TimeoutError" || name === "AbortError";
  return {
    text: timeout ? "timed out or cancelled" : withoutKey(error instanceof Error ? error.message : String(error), key),
    neverArrived: typeof cause === "string" && NEVER_ARRIVED.has(cause),
    timeout,
  };
}

function headers(key: string, withBody: boolean): Record<string, string> {
  return {
    Authorization: `Bearer ${key}`,
    "X-Title": "seenstat",
    Accept: "application/json",
    ...(withBody ? { "Content-Type": "application/json" } : {}),
  };
}

// Reading the response ----------------------------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** The text of the answer: a string, or a list of parts (then all text parts joined). */
function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((part) => (isObj(part) && typeof part.text === "string" ? part.text : "")).join("");
  return "";
}

/**
 * Cost according to the response. null when OpenRouter names none (callers then count the estimate, the safe side).
 * With BYOK (the account uses its own provider key, usage.is_byok true) usage.cost is only the OpenRouter fee, often 0: the
 * provider bills usage.cost_details.upstream_inference_cost directly. Both are real money, so both count. Measured 2026-12-01.
 */
export function costOf(body: Record<string, unknown> | null, sandbox: boolean): number | null {
  if (sandbox) return 0;
  const usage = body && isObj(body.usage) ? body.usage : null;
  const cost = num(usage?.cost);
  if (cost === null || cost < 0) return null;
  if (usage?.is_byok === true) {
    const details = isObj(usage.cost_details) ? usage.cost_details : null;
    const upstream = num(details?.upstream_inference_cost);
    return upstream !== null && upstream > 0 ? cost + upstream : cost;
  }
  return cost;
}

function errorOf(body: Obj | null): { code: number | null; message: string } | null {
  if (!body || !isObj(body.error)) return null;
  const raw = body.error.code;
  let code: number | null = null;
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) code = raw;
  else if (typeof raw === "string" && /^\d+$/.test(raw)) code = Number(raw);
  return { code, message: str(body.error.message) ?? "" };
}

// One answer -------------------------------------------------------------------------------------------------------

export interface AnswerRequest {
  /** OpenRouter model id WITHOUT ":online". In the sandbox the sandbox model is sent instead. */
  model: string;
  /** plugin: native web plugin; builtin: the model searches by itself (Perplexity); none: no web search. */
  search: "plugin" | "builtin" | "none";
  prompt: string;
  temperature?: number;
  maxTokens?: number;
  /** OpenRouter response_format (structured output), e.g. a JSON schema. Not sent in the sandbox: free models often lack it. */
  responseFormat?: Record<string, unknown>;
  /**
   * How much the model may think before it answers (OpenRouter `reasoning`). A model that thinks by default can spend the whole
   * `maxTokens` on it and return no text. Not sent in the sandbox. Optional addition, 2026-12-02.
   */
  reasoning?: { effort: "low" | "medium" | "high" };
}

export type AnswerResult =
  | {
      status: "ok";
      text: string;
      sources: Source[];
      /** Field `model` of the response: which version really answered. */
      modelVersion: string | null;
      tokensIn: number | null;
      tokensOut: number | null;
      finishReason: string | null;
      /** usage.cost in USD. null = not named. Always 0 in the sandbox. */
      costUsd: number | null;
      durationMs: number;
    }
  | {
      status: "error";
      /** HTTP status or error.code. null when there was no response at all, or a response without text. */
      code: number | null;
      message: string;
      /** What the provider charged despite the error, according to usage.cost. Usually 0. */
      costUsd: number;
      durationMs: number;
    };

/** The body as it goes to /chat/completions. Separate so tests can check it. */
export function requestBody(request: AnswerRequest, sandbox: boolean, sandboxModel: string = SANDBOX_MODEL): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: sandbox ? sandboxModel : request.model,
    messages: [{ role: "user", content: request.prompt }],
    temperature: request.temperature ?? TEMPERATURE,
    max_tokens: request.maxTokens ?? MAX_TOKENS,
  };
  // Models with built-in search (Perplexity) search by themselves. The sandbox never searches: with web search even a free model costs money.
  if (!sandbox && request.search === "plugin") body.plugins = [WEB_PLUGIN];
  if (!sandbox && request.responseFormat) body.response_format = request.responseFormat;
  if (!sandbox && request.reasoning) body.reasoning = { ...request.reasoning };
  return body;
}

function combinedSignal(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([timeout, signal]) : timeout;
}

/**
 * Fetches ONE answer. Returns "ok" or "error"; throws OpenRouterUnclearError when, after sending, it stays open whether the answer
 * was charged (timeout, connection lost, unreadable body under HTTP 2xx).
 */
export async function fetchAnswer(request: AnswerRequest, options: ClientOptions): Promise<AnswerResult> {
  const key = options.key;
  const sandbox = options.sandbox === true;
  const fetchFn = options.fetch ?? fetch;
  const wait = options.wait ?? defaultWait;
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const payload = JSON.stringify(requestBody(request, sandbox, options.sandboxModel ?? SANDBOX_MODEL));
  const start = now();
  const duration = () => Math.max(0, now() - start);
  const clean = (text: string) => withoutKey(text, key);

  for (let attempt = 1; ; attempt += 1) {
    if (options.signal?.aborted) {
      // Not sent in this attempt. If an earlier attempt failed safely, nothing was charged.
      return { status: "error", code: null, message: "Cancelled before sending.", costUsd: 0, durationMs: duration() };
    }
    const lastAttempt = attempt >= maxAttempts;
    let response: Response | null = null;
    let network: ReturnType<typeof readNetworkError> | null = null;
    try {
      response = await fetchFn(`${OPENROUTER_BASE}/chat/completions`, {
        method: "POST",
        headers: headers(key, true),
        body: payload,
        signal: combinedSignal(options.timeoutMs ?? ANSWER_TIMEOUT_MS, options.signal),
      });
    } catch (error) {
      network = readNetworkError(error, key);
    }

    if (!response) {
      const text = network?.text ?? "no response";
      if (network?.neverArrived) {
        // Certainly nothing charged: the connection never came about.
        if (lastAttempt) return { status: "error", code: null, message: `OpenRouter not reachable (${text}), gave up after ${maxAttempts} attempts.`, costUsd: 0, durationMs: duration() };
        await wait(waitMs(attempt, random));
        continue;
      }
      throw new OpenRouterUnclearError(`OpenRouter: ${text}. It is open whether the answer was charged, so it was not sent again.`);
    }

    let rawText: string;
    try {
      rawText = await response.text();
    } catch (error) {
      throw new OpenRouterUnclearError(`OpenRouter: the response broke off (${readNetworkError(error, key).text}). It is open whether it was charged, so it was not sent again.`);
    }
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
    const body = isObj(parsed) ? parsed : null;
    const cost = costOf(body, sandbox);
    const bodyError = errorOf(body);

    if (!response.ok) {
      const code = bodyError?.code ?? response.status;
      const message = clean(bodyError?.message ? `OpenRouter error ${code}: ${bodyError.message}` : `OpenRouter answered with HTTP ${response.status}.`);
      // Repeat only when the provider certainly charged nothing: matching code AND no cost in the error body.
      if (RETRYABLE.has(response.status) && !(cost !== null && cost > 0) && !lastAttempt) {
        await wait(waitMs(attempt, random));
        continue;
      }
      return {
        status: "error",
        code,
        message: lastAttempt && RETRYABLE.has(response.status) ? `${message.replace(/[.!?]?$/, ".")} Gave up after ${maxAttempts} attempts.` : message,
        costUsd: cost ?? 0,
        durationMs: duration(),
      };
    }

    // HTTP 2xx. An unreadable body does not mean "nothing charged": safe side.
    if (body === null) throw new OpenRouterUnclearError(`OpenRouter: unreadable response (HTTP ${response.status}). It is open whether it was charged, so it was not sent again.`);

    const choices = Array.isArray(body.choices) ? body.choices : [];
    const choice = isObj(choices[0]) ? choices[0] : null;
    if (!choice) {
      const code = bodyError ? (bodyError.code ?? response.status) : response.status;
      const message = bodyError?.message ? `OpenRouter error ${code}: ${bodyError.message}` : "The response contains no choice.";
      return { status: "error", code, message: clean(message), costUsd: cost ?? 0, durationMs: duration() };
    }

    const message = isObj(choice.message) ? choice.message : null;
    const finishReason = str(choice.finish_reason);
    const text = textOf(message?.content).trim();
    if (text === "") {
      const reason = finishReason ? ` (finish_reason ${finishReason})` : "";
      return { status: "error", code: null, message: clean(`The response contains no text${reason}.`), costUsd: cost ?? 0, durationMs: duration() };
    }

    // Citations: annotations (OpenAI form) AND citations (Perplexity), merged in order; a URL that comes twice is one source
    // with the title of the annotation and the number of the citation. citations[] is what Perplexity numbers in its text:
    // "[13]" is citations[12], so its position plus 1 is kept as `index`.
    const input: Array<{ url: string; title?: string | null; index?: number }> = [];
    const annotations = Array.isArray(message?.annotations) ? message.annotations : [];
    const citations = Array.isArray(body.citations) ? body.citations : null;
    const urlAnnotations = annotations.filter((a): a is Obj => isObj(a) && a.type === "url_citation" && isObj(a.url_citation));
    const entries = urlAnnotations
      .map((a) => a.url_citation as Obj)
      .map((c) => ({ url: str(c.url), title: str(c.title) }))
      .filter((e): e is { url: string; title: string | null } => e.url !== null);
    // Without citations[] (OpenRouter sends Perplexity's list only as annotations, measured 2026-12-02), which number in the
    // text ("[3]") belongs to which annotation is worked out in footnotes.ts. Only Perplexity numbers its sources in the text.
    const numbers = citations === null && request.search === "builtin" ? footnoteNumbers(text, entries) : [];
    entries.forEach((e, i) => {
      const n = numbers[i];
      input.push(n !== undefined ? { ...e, index: n } : e);
    });
    if (citations) citations.forEach((url, i) => {
      if (typeof url === "string") input.push({ url, index: i + 1 });
    });

    const usage = isObj(body.usage) ? body.usage : null;
    return {
      status: "ok",
      text,
      sources: sourcesFrom(input),
      modelVersion: str(body.model),
      tokensIn: num(usage?.prompt_tokens),
      tokensOut: num(usage?.completion_tokens),
      finishReason,
      costUsd: cost,
      durationMs: duration(),
    };
  }
}
