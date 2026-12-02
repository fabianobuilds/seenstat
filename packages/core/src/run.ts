// One check: questions x engines x runs, with the budget guard BEFORE every call.
//
// The guard: money already spent (binding usage.cost) plus the RESERVES of calls in flight plus the reserve of the next call
// plus the reserve for reading the provider names may never exceed the budget. A reserve is the most an answer is assumed to
// cost, not its average: twice the estimate, or the estimate plus max_tokens at the model's output price, whichever is higher
// (cost.ts, answerReserveUsd); it grows with the highest real cost seen for that model in this run. After an answer its real
// cost replaces its reserve. When the next call does not fit, the run waits for calls in flight (their real cost is mostly far
// below the reserve) and only then stops. So parallel calls can never together run past the budget.
// The plan runs in the order run, question, engine: when the budget stops it, finished questions are complete across engines.
//
// 401 (key) and 402 (credit) stop the whole run. "unclear" answers count with their reserve and are never sent again.
//
// After the answers, one cheap call reads the provider NAMES of every ok answer (names.ts), so "recommended instead" also
// counts providers written without a web address. The most it can cost is reserved in the budget from the start. When it fails
// or the budget does not cover it, competitors stay counted by web address and the notes say so. Products of the checked company
// that this step finds ("VideoAsk (by Typeform)") count neither as other providers nor before the company in its place, and
// every provider of an answer gets the key it is counted under in the summary (Provider.key).

import { analyzeAnswer } from "./analyze";
import { answerReserveUsd, costPerQuestion, effectiveBudget, HARD_BUDGET_CAP_USD, resolveEngines, resolveMaxTokens, resolveRuns, resolveTier } from "./cost";
import { countryFromDomain, languageForCountry, normalizeCountry, normalizeDomain, normalizeLanguage, ownRules } from "./domain";
import { labelsFor, modelFor, NAMES_ESTIMATE_PER_ANSWER_USD, SANDBOX_MODEL, SUGGEST_ESTIMATE_USD } from "./models";
import { namesReserveUsd, ownProductDomains, providersFromDomains, readProviderNames } from "./names";
import { fetchAnswer, OpenRouterUnclearError, withoutKey } from "./openrouter";
import { readHomepage } from "./page";
import { resolveSources } from "./redirect";
import { BudgetError, deriveBrandTerms, suggestQuestions } from "./suggest";
import { summarize, withProviderKeys } from "./summarize";
import type { Answer, CheckInput, CheckResult, Engine, EngineModel, ProgressEvent, RunOptions } from "./types";

export const DEFAULT_CONCURRENCY = 8;
/** Questions drafted when the caller brings none, if the budget covers them. */
export const DEFAULT_CHECK_QUESTIONS = 4;
export const MAX_QUESTIONS = 25;
export const MAX_QUESTION_LENGTH = 500;
/** This many failed answers in a row (any engine) stop the run: something is broken and retrying everything costs time. */
export const MAX_ERRORS_IN_A_ROW = 6;
const EPSILON = 1e-9;

interface Task {
  engine: Engine;
  model: EngineModel;
  question: string;
  run: number;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

function cleanQuestions(questions: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of questions) {
    if (typeof raw !== "string") continue;
    const q = raw.replace(/\s+/g, " ").trim();
    if (q === "") continue;
    if (q.length > MAX_QUESTION_LENGTH) throw new RangeError(`A question is longer than ${MAX_QUESTION_LENGTH} characters.`);
    const key = q.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(q);
  }
  if (out.length > MAX_QUESTIONS) throw new RangeError(`At most ${MAX_QUESTIONS} questions per check, got ${out.length}.`);
  return out;
}

function skipped(task: Task, reason: string): Answer {
  return {
    engine: task.engine,
    model: task.model.model,
    question: task.question,
    run: task.run,
    status: "skipped",
    error: reason,
    mentioned: false,
    cited: false,
    position: null,
    providerDomains: [],
    sources: [],
    costUsd: 0,
    durationMs: 0,
  };
}

export async function runCheck(input: CheckInput, options: RunOptions): Promise<CheckResult> {
  const startedAt = new Date().toISOString();
  const notes: string[] = [];
  const domain = normalizeDomain(input.domain);
  const country = normalizeCountry(input.country) ?? countryFromDomain(domain);
  const language = normalizeLanguage(input.language) ?? languageForCountry(country);
  const engines = resolveEngines(input.engines);
  const tier = resolveTier(input.tier);
  const runs = resolveRuns(input.runs);
  const budget = effectiveBudget(input.budgetUsd);
  const maxTokens = resolveMaxTokens(options.maxTokens);
  if (input.budgetUsd > HARD_BUDGET_CAP_USD) notes.push(`Budget capped at the hard limit of ${HARD_BUDGET_CAP_USD} USD per check.`);
  const concurrency = Math.max(1, Math.min(32, Math.floor(options.concurrency ?? DEFAULT_CONCURRENCY)));
  const sandbox = options.sandbox === true;
  if (sandbox) notes.push("Sandbox: a free model without web search answered. The numbers show the mechanics, not real visibility.");
  const key = options.openrouterKey;
  const emit = (event: ProgressEvent) => {
    try {
      options.onProgress?.(event);
    } catch {
      // A broken progress handler must never break a paid run.
    }
  };

  let spent = 0;
  let questions = cleanQuestions(input.questions ?? []);
  let brandTerms = [...new Set((input.brandTerms ?? []).map((t) => t.trim()).filter((t) => t !== ""))];

  if (questions.length === 0) {
    // Draft questions first; this call is part of the check and of its budget.
    // As many questions as the budget covers after drafting, at least 1, at most DEFAULT_CHECK_QUESTIONS.
    // Each answer also reserves its share of reading the provider names afterwards.
    const perQuestion = (costPerQuestion(engines, tier) + engines.length * NAMES_ESTIMATE_PER_ANSWER_USD) * runs;
    const count = sandbox ? DEFAULT_CHECK_QUESTIONS : Math.max(1, Math.min(DEFAULT_CHECK_QUESTIONS, Math.floor((budget - SUGGEST_ESTIMATE_USD) / perQuestion + 1e-9)));
    const suggestion = await suggestQuestions({ domain, country, language, count, budgetUsd: Math.min(budget, Math.max(SUGGEST_ESTIMATE_USD, 0.05)) }, options);
    spent += suggestion.costUsd;
    questions = suggestion.questions;
    if (brandTerms.length === 0) brandTerms = suggestion.brandTerms;
    notes.push(...(suggestion.notes ?? []));
  } else if (brandTerms.length === 0) {
    const page = await readHomepage(domain, { fetch: options.fetch, signal: options.signal });
    brandTerms = deriveBrandTerms(domain, page);
  }

  const rules = { hostRules: ownRules(domain), brandTerms };
  const tasks: Task[] = [];
  for (let run = 1; run <= runs; run += 1) {
    for (const question of questions) {
      for (const engine of engines) tasks.push({ engine, model: modelFor(engine, tier), question, run });
    }
  }
  const total = tasks.length;
  const answers = new Map<Task, Answer>();
  emit({ type: "planned", done: 0, total, costUsd: round6(spent) });

  // Kept free for reading the provider names after the answers: the most that step can cost.
  const namesReserve = sandbox ? 0 : namesReserveUsd(total);
  const highestCost = new Map<string, number>();
  const reserveFor = (task: Task) => (sandbox ? 0 : answerReserveUsd(task.model, maxTokens, highestCost.get(task.model.model) ?? 0));
  let reserved = 0;
  let done = 0;
  let stoppedByBudget = false;
  // Set from inside the workers; an object so the loop below always reads the current value.
  const state: { fatal: string | null } = { fatal: null };
  let errorsInARow = 0;

  const execute = async (task: Task, reserve: number): Promise<void> => {
    // The model that is really sent: in the sandbox the free model, never the paid one.
    const sentModel = sandbox ? (options.sandboxModel ?? SANDBOX_MODEL) : task.model.model;
    let answer: Answer;
    try {
      const result = await fetchAnswer(
        { model: task.model.model, search: task.model.search === "builtin" ? "builtin" : "plugin", prompt: task.question, maxTokens },
        { key, sandbox, sandboxModel: options.sandboxModel, fetch: options.fetch, signal: options.signal },
      );
      if (result.status === "ok") {
        // No cost in the response: count the reserve, the safe side.
        const cost = result.costUsd ?? reserve;
        // Gemini cites through Google redirects: resolve them first, or "cited" is always 0 for Gemini.
        const sources = await resolveSources(result.sources, { fetch: options.fetch, signal: options.signal });
        const analysis = analyzeAnswer(result.text, sources, rules);
        answer = {
          engine: task.engine,
          model: result.modelVersion ?? sentModel,
          question: task.question,
          run: task.run,
          status: "ok",
          text: result.text,
          ...analysis,
          sources,
          costUsd: round6(cost),
          durationMs: result.durationMs,
        };
        if (!sandbox && result.costUsd !== null) highestCost.set(task.model.model, Math.max(highestCost.get(task.model.model) ?? 0, result.costUsd));
        errorsInARow = 0;
      } else {
        answer = {
          engine: task.engine,
          model: sentModel,
          question: task.question,
          run: task.run,
          status: "error",
          error: result.message,
          mentioned: false,
          cited: false,
          position: null,
          providerDomains: [],
          sources: [],
          costUsd: round6(result.costUsd),
          durationMs: result.durationMs,
        };
        errorsInARow += 1;
        if (result.code === 401) state.fatal = "OpenRouter rejected the API key (401). Check OPENROUTER_API_KEY.";
        else if (result.code === 402) state.fatal = "OpenRouter reports insufficient credit (402). Add credit or lower the plan.";
        else if (errorsInARow >= MAX_ERRORS_IN_A_ROW) state.fatal = `${MAX_ERRORS_IN_A_ROW} answers in a row failed; the run stopped. Last error: ${result.message}`;
      }
    } catch (error) {
      const unclear = error instanceof OpenRouterUnclearError;
      answer = {
        engine: task.engine,
        model: sentModel,
        question: task.question,
        run: task.run,
        status: unclear ? "unclear" : "error",
        error: withoutKey(error instanceof Error ? error.message : String(error), key),
        mentioned: false,
        cited: false,
        position: null,
        providerDomains: [],
        sources: [],
        // Unclear may have been charged: count the reserve, the safe side.
        costUsd: unclear ? round6(reserve) : 0,
        durationMs: 0,
      };
      errorsInARow += 1;
      if (errorsInARow >= MAX_ERRORS_IN_A_ROW) state.fatal = `${MAX_ERRORS_IN_A_ROW} answers in a row failed; the run stopped. Last error: ${answer.error ?? ""}`;
    }
    reserved -= reserve;
    spent += answer.costUsd;
    done += 1;
    answers.set(task, answer);
    emit({ type: "answer", done, total, costUsd: round6(spent), answer });
  };

  const queue = [...tasks];
  const inFlight = new Set<Promise<void>>();
  while (queue.length > 0) {
    if (state.fatal || options.signal?.aborted) break;
    if (inFlight.size >= concurrency) {
      await Promise.race(inFlight);
      continue;
    }
    const next = queue[0] as Task;
    const reserve = reserveFor(next);
    if (spent + reserved + reserve + namesReserve > budget + EPSILON) {
      if (inFlight.size > 0) {
        await Promise.race(inFlight);
        continue;
      }
      stoppedByBudget = true;
      emit({ type: "budget", done, total, costUsd: round6(spent) });
      break;
    }
    queue.shift();
    reserved += reserve;
    const p: Promise<void> = execute(next, reserve).finally(() => inFlight.delete(p));
    inFlight.add(p);
  }
  await Promise.all(inFlight);

  const fatal = state.fatal;
  const reason = fatal
    ? `Not sent: ${fatal}`
    : options.signal?.aborted
      ? "Not sent: the check was cancelled."
      : `Not sent: the budget of ${budget} USD would have been exceeded.`;
  for (const task of queue) answers.set(task, skipped(task, reason));
  if (fatal) notes.push(fatal);
  if (stoppedByBudget) notes.push(`Stopped by the budget of ${budget} USD after ${done} of ${total} answers.`);

  let ordered = tasks.map((t) => answers.get(t) ?? skipped(t, reason));

  // Provider names: one cheap call (per up to 20 answers) over the ok answers, within what is left of the budget.
  let namesCostUsd = 0;
  const ok = ordered.filter((a) => a.status === "ok");
  if (ok.length > 0 && !fatal && !options.signal?.aborted) {
    const nameRules = { hostRules: rules.hostRules, brandTerms };
    const outcome = await readProviderNames(ok, {
      key,
      rules: nameRules,
      budgetUsd: Math.max(0, budget - spent),
      sandbox,
      sandboxModel: options.sandboxModel,
      fetch: options.fetch,
      signal: options.signal,
    });
    namesCostUsd = outcome.costUsd;
    spent += outcome.costUsd;
    if (outcome.providers.size > 0) {
      // Own products are no other providers: their websites leave the provider domains and the place of the company.
      const productSites = outcome.ownProductSites;
      ordered = ordered.map((a) => {
        if (a.status !== "ok") return a;
        const domains = ownProductDomains(a, productSites, rules.hostRules);
        const read = outcome.providers.get(a);
        return { ...a, ...domains, providers: read ?? providersFromDomains({ providerDomains: domains.providerDomains }, nameRules) };
      });
      if (outcome.ownProducts.length > 0) {
        const shown = outcome.ownProducts.slice(0, 5).map((p) => p.name);
        notes.push(`Counted as products of ${brandTerms[0] ?? domain}, not as other companies: ${shown.join(", ")}.`);
      }
      const unread = ok.length - outcome.providers.size;
      if (unread > 0) notes.push(`Provider names were read for ${outcome.providers.size} of ${ok.length} answers; in the other ${unread}, only providers written as a web address count (${outcome.problem ?? "not covered"}).`);
    } else {
      notes.push(`Recommended instead counts only providers written as a web address: ${outcome.problem ?? "the provider names could not be read"}.`);
    }
  }

  // Every recommended provider carries the key it is counted under in summary.competitors.
  ordered = withProviderKeys(ordered);
  const labels = labelsFor(tier);
  const costUsd = round6(spent);
  emit({ type: "done", done, total, costUsd });

  return {
    input: { domain, country, language, tier, runs, brandTerms, questions, engines },
    answers: ordered,
    summary: summarize(ordered, labels, { domain }),
    costUsd,
    stoppedByBudget,
    startedAt,
    finishedAt: new Date().toISOString(),
    ...(notes.length ? { notes } : {}),
    namesCostUsd: round6(namesCostUsd),
  };
}

export { BudgetError };
