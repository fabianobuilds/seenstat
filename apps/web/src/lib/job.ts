// The background run of one check: questions, answers, result. Started with after() by POST /api/check.
import * as core from "@seenstat/core";
import type { CheckInput, CheckResult, Engine, QuestionSuggestion, RunOptions } from "@seenstat/core";
import { questionsStepFrom } from "./core-extra";
import { query, queryOne } from "./db";
import { engineMode, fakeDelayMs, type Env } from "./env";
import { fakeRunCheck, fakeSuggestQuestions } from "./fake-engine";
import {
  ANSWER_MAX_TOKENS,
  CHECK_BUDGET_USD,
  CHECK_CONCURRENCY,
  ENGINES,
  QUESTION_COUNT,
  QUESTIONS_BUDGET_USD,
  QUESTIONS_FAILURE_USD,
  RESERVED_COST_USD,
  RUN_TIMEOUT_MS,
} from "./limits";
import { redact } from "./redact";
import { compactResult } from "./stored";
import type { Progress } from "./view";

export interface MeasuringEngine {
  suggestQuestions: (
    input: { domain: string; country?: string; language?: string; count?: number; budgetUsd?: number },
    options: RunOptions,
  ) => Promise<QuestionSuggestion>;
  runCheck: (input: CheckInput, options: RunOptions) => Promise<CheckResult>;
}

const coreEngine: MeasuringEngine = { suggestQuestions: core.suggestQuestions, runCheck: core.runCheck };

function fakeEngine(env: Env): MeasuringEngine {
  const delayMs = fakeDelayMs(env);
  return {
    suggestQuestions: (input) => fakeSuggestQuestions(input, { delayMs }),
    runCheck: (input, options) => fakeRunCheck(input, { ...options, delayMs }),
  };
}

class JobError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export { redact };

/**
 * What a check that failed while writing the questions costs: what the core reports (QuestionsError carries costUsd),
 * else the cap of the question step. No answer was requested yet, so the worst case of the whole check would be wrong.
 */
export function questionsFailureCost(error: unknown): number {
  const reported = error && typeof error === "object" ? (error as { costUsd?: unknown }).costUsd : undefined;
  return typeof reported === "number" && Number.isFinite(reported) && reported >= 0 ? reported : QUESTIONS_FAILURE_USD;
}

async function setProgress(id: string, progress: Progress): Promise<void> {
  await query("update checks set progress = $2::jsonb where id = $1 and status = 'running'", [id, JSON.stringify(progress)]);
}

export async function runCheckJob(
  id: string,
  deps: { env?: Env; engine?: MeasuringEngine; now?: () => Date; timeoutMs?: number } = {},
): Promise<void> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? (() => new Date());
  const claimed = await queryOne<{ domain: string; country: string | null; input: { fake?: boolean } | null }>(
    `update checks set status = 'running', progress = $2::jsonb
      where id = $1 and status = 'queued' returning domain, country, input`,
    [id, JSON.stringify({ stage: "starting", done: 0, total: 0 })],
  );
  if (!claimed) return;

  const fake = claimed.input?.fake === true;
  let stage: Progress["stage"] = "starting";
  let spent = 0;
  let answersCost = 0;
  const signal = AbortSignal.timeout(deps.timeoutMs ?? RUN_TIMEOUT_MS);

  try {
    const mode = engineMode(env);
    if (fake ? mode.kind !== "fake" : mode.kind !== "real") throw new JobError("not_configured");
    const engine = deps.engine ?? (fake ? fakeEngine(env) : coreEngine);
    const openrouterKey = mode.kind === "real" ? mode.openrouterKey : "";

    stage = "questions";
    await setProgress(id, { stage, done: 0, total: 0 });
    const suggestion = await engine.suggestQuestions(
      { domain: claimed.domain, country: claimed.country ?? undefined, count: QUESTION_COUNT, budgetUsd: QUESTIONS_BUDGET_USD },
      { openrouterKey, signal },
    );
    spent = suggestion.costUsd;

    stage = "answers";
    const questions = suggestion.questions.slice(0, QUESTION_COUNT);
    // Progress per AI, and the questions as soon as they are written, so the waiting page can show them
    const perEngine: Partial<Record<Engine, { done: number; total: number }>> = Object.fromEntries(
      ENGINES.map((engine) => [engine, { done: 0, total: questions.length }]),
    );
    let total = questions.length * ENGINES.length;
    let done = 0;
    const snapshot = (): Progress => ({
      stage: "answers",
      done,
      total,
      questions,
      engines: Object.fromEntries(Object.entries(perEngine).map(([engine, count]) => [engine, { ...count }])),
    });
    await setProgress(id, snapshot());
    let writes = Promise.resolve();
    const result = await engine.runCheck(
      {
        domain: claimed.domain,
        country: suggestion.country,
        language: suggestion.language,
        brandTerms: suggestion.brandTerms,
        questions,
        engines: ENGINES,
        tier: "cheap",
        runs: 1,
        budgetUsd: CHECK_BUDGET_USD,
      },
      {
        openrouterKey,
        signal,
        concurrency: CHECK_CONCURRENCY,
        maxTokens: ANSWER_MAX_TOKENS,
        onProgress: (event) => {
          answersCost = event.costUsd;
          done = event.done;
          if (event.total > 0) total = event.total;
          const count = event.type === "answer" && event.answer ? perEngine[event.answer.engine] : undefined;
          if (count) count.done = Math.min(count.total, count.done + 1);
          const progress = snapshot();
          writes = writes.then(() => setProgress(id, progress)).catch(() => {});
        },
      },
    );
    await writes;
    const answered = result.answers.length;
    await query(
      `update checks set status = 'done', result = $2::jsonb, cost_usd = $3::float8, progress = $4::jsonb,
              finished_at = $5::timestamptz, error = null
        where id = $1`,
      [
        id,
        JSON.stringify({ ...compactResult(result), questionsStep: questionsStepFrom(suggestion, questions.length) }),
        spent + result.costUsd,
        JSON.stringify({ stage: "done", done: answered, total: answered }),
        now().toISOString(),
      ],
    );
  } catch (error) {
    // A QuestionsError comes from the website itself (unreadable homepage, no usable questions): only that locks the site
    const code =
      error instanceof JobError
        ? error.code
        : error instanceof core.QuestionsError
          ? error.code === "no_page" || error.code === "no_page_text"
            ? "page_unreadable"
            : "questions_failed"
          : signal.aborted
            ? "timeout"
            : "engine_error";
    // Failed while writing the questions: only that step was paid. Once answers may have been requested and the run broke
    // off, the real cost is not known: keep the worst case reserved.
    const cost =
      fake || stage === "starting"
        ? 0
        : stage === "questions"
          ? questionsFailureCost(error)
          : Math.max(spent + answersCost, RESERVED_COST_USD);
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[seenstat] check ${id} failed (${code}): ${redact(message, env)}`);
    await query(
      `update checks set status = 'failed', error = $2, cost_usd = $3::float8, finished_at = $4::timestamptz
        where id = $1 and status in ('queued', 'running')`,
      [id, code, cost, now().toISOString()],
    );
  }
}
