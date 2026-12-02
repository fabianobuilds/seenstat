// The seenstat command. main() takes its input and output as parameters, so tests run it without a terminal.

import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import {
  DEFAULT_BUDGET_USD,
  estimateCost,
  InvalidDomainError,
  QuestionsError,
  runCheck as coreRunCheck,
  suggestQuestions as coreSuggestQuestions,
  summarize,
  withoutKey,
  type ProgressEvent,
} from "@seenstat/core";
import { HELP, parse, UsageError, VERSION, type CheckArgs, type QuestionsArgs, type ReportArgs } from "./args";
import { formatCheck, formatQuestions, kindsFor, progressLine, questionLines, styleFor, usd, type CliResult, type QuestionKind } from "./format";
import { renderHtml } from "./html";
import { KeyError, loadKey } from "./key";
import { mcpMaxUsd, startMcpServer } from "./mcp";
import { questionCountForBudget } from "./plan";

export interface Io {
  stdout: { write: (text: string) => unknown; isTTY?: boolean };
  stderr: { write: (text: string) => unknown; isTTY?: boolean };
  stdinIsTTY: boolean;
  env: NodeJS.ProcessEnv;
  /** Asks a yes/no question on the terminal. */
  confirm: (question: string) => Promise<boolean>;
  writeFile: (path: string, content: string) => void;
  readFile?: (path: string) => string;
  signal?: AbortSignal;
  fetch?: typeof fetch;
  runCheck?: typeof coreRunCheck;
  suggestQuestions?: typeof coreSuggestQuestions;
  /** Permission bits of a file, for the key file check. Tests inject it. */
  fileMode?: (path: string) => number | null;
}

/** Free model for --sandbox: SEENSTAT_SANDBOX_MODEL when set (an id ending in ":free"), else the default of the core. */
export function sandboxModel(env: NodeJS.ProcessEnv): string | undefined {
  const id = env.SEENSTAT_SANDBOX_MODEL?.trim();
  return id && /^[\w.-]+\/[\w.:-]+:free$/.test(id) ? id : undefined;
}

/** Above this estimate the command asks before spending, unless --yes. */
export const CONFIRM_ABOVE_USD = DEFAULT_BUDGET_USD;
const DRAFT_BUDGET_USD = 0.05;

export async function defaultConfirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await rl.question(`${question} [y/N] `);
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

async function check(args: CheckArgs, io: Io): Promise<number> {
  const key = loadKey({ keyFile: args.keyFile, env: io.env, mode: io.fileMode });
  const err = (text: string) => io.stderr.write(`${text}\n`);
  const errStyle = styleFor(io.stderr, io.env);
  const runCheck = io.runCheck ?? coreRunCheck;
  const suggestQuestions = io.suggestQuestions ?? coreSuggestQuestions;
  const base = { openrouterKey: key, sandbox: args.sandbox, sandboxModel: sandboxModel(io.env), fetch: io.fetch, signal: io.signal };
  if (args.sandbox) err(errStyle.dim("Sandbox: a free model without web search answers. Nothing is charged and nothing real is measured."));

  let questions = args.questions;
  let brandTerms = args.brands;
  let draftCost = 0;
  // Kind of each drafted question (general or specialty); questions of your own have none.
  let questionKinds: QuestionKind[] | undefined;
  const draftNotes: string[] = [];
  // One question across all chosen engines and runs, including reading the provider names afterwards.
  const perQuestion = estimateCost({ questionCount: 1, engines: args.engines, tier: args.tier, runs: args.runs });

  if (questions.length === 0) {
    const count = args.count ?? questionCountForBudget(args.budget, perQuestion);
    err(errStyle.dim(`Reading ${args.domain} and drafting ${count} buyer question${count === 1 ? "" : "s"}...`));
    const s = await suggestQuestions({ domain: args.domain, country: args.country ?? undefined, language: args.language ?? undefined, count, budgetUsd: Math.min(args.budget, DRAFT_BUDGET_USD) }, base);
    questions = s.questions;
    questionKinds = kindsFor(s.questions, s.questionKinds);
    if (brandTerms.length === 0) brandTerms = s.brandTerms;
    draftCost = s.costUsd;
    draftNotes.push(...(s.notes ?? []));
    err(questionLines(questions, questionKinds, errStyle).join("\n"));
  }

  const answers = questions.length * args.engines.length * args.runs;
  const estimate = estimateCost({ questionCount: questions.length, engines: args.engines, tier: args.tier, runs: args.runs });
  const remaining = Math.max(0, args.budget - draftCost);
  err(`Estimated cost ${usd(estimate)} for ${answers} answer${answers === 1 ? "" : "s"}, budget ${usd(args.budget)}.${args.sandbox ? " (Sandbox: free.)" : ""}`);
  if (!args.sandbox && estimate > remaining) {
    const fits = Math.max(0, Math.floor((remaining / estimate) * answers));
    err(errStyle.dim(`The budget covers about ${fits} of ${answers} answers; the check stops before it would exceed the budget. Raise it with --budget.`));
  }
  const atStake = Math.min(estimate, remaining);
  if (!args.sandbox && !args.yes && atStake > CONFIRM_ABOVE_USD) {
    if (!io.stdinIsTTY) {
      err(`This check may cost up to ${usd(atStake)}. Add --yes to run it without asking.`);
      return 2;
    }
    if (!(await io.confirm(`This check may cost up to ${usd(atStake)}. Continue?`))) {
      err("Nothing was sent.");
      return 2;
    }
  }

  const live = io.stderr.isTTY === true;
  const onProgress = (event: ProgressEvent) => {
    if (event.type === "answer" && live) io.stderr.write(`\r${progressLine(event.done, event.total, event.costUsd + draftCost)}   `);
    if (event.type === "done" && live) io.stderr.write("\n");
  };
  const result = await runCheck(
    { domain: args.domain, country: args.country ?? undefined, language: args.language ?? undefined, questions, brandTerms, engines: args.engines, tier: args.tier, runs: args.runs, budgetUsd: Math.max(0.000001, remaining) },
    { ...base, onProgress },
  );
  const notes = [...draftNotes, ...(result.notes ?? [])];
  const kinds = kindsFor(result.input.questions, questionKinds);
  const merged: CliResult = { ...result, costUsd: Math.round((result.costUsd + draftCost) * 1e6) / 1e6, ...(kinds ? { questionKinds: kinds } : {}) };
  if (notes.length) merged.notes = notes;
  else delete merged.notes;

  if (args.json) io.stdout.write(`${JSON.stringify(merged, null, 2)}\n`);
  else io.stdout.write(`${formatCheck(merged, styleFor(io.stdout, io.env))}\n`);
  if (args.html) {
    io.writeFile(args.html, renderHtml(merged));
    err(`HTML report written to ${args.html}`);
  }
  return merged.answers.some((a) => a.status === "ok") ? 0 : 1;
}

async function questionsCommand(args: QuestionsArgs, io: Io): Promise<number> {
  const key = loadKey({ keyFile: args.keyFile, env: io.env, mode: io.fileMode });
  const suggestQuestions = io.suggestQuestions ?? coreSuggestQuestions;
  const s = await suggestQuestions(
    { domain: args.domain, country: args.country ?? undefined, language: args.language ?? undefined, count: args.count, budgetUsd: DRAFT_BUDGET_USD },
    { openrouterKey: key, sandbox: args.sandbox, sandboxModel: sandboxModel(io.env), fetch: io.fetch, signal: io.signal },
  );
  const estimate = { cheap: estimateCost({ questionCount: s.questions.length, tier: "cheap" }), deep: estimateCost({ questionCount: s.questions.length, tier: "deep" }) };
  if (args.json) io.stdout.write(`${JSON.stringify({ ...s, estimateUsd: estimate }, null, 2)}\n`);
  else io.stdout.write(`${formatQuestions(s, estimate, styleFor(io.stdout, io.env))}\n`);
  return 0;
}

/** A check result as written by --json, checked just enough to render it. Kinds of questions only when they fit. */
export function readResult(text: string): CliResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new UsageError("The file is not JSON. Use a file written by seenstat check --json.");
  }
  const r = raw as Partial<CliResult> | null;
  if (!r || typeof r !== "object" || !r.input || !Array.isArray(r.answers) || !r.summary || typeof r.costUsd !== "number") {
    throw new UsageError("The file does not look like a seenstat check result (seenstat check --json).");
  }
  const result = r as CliResult;
  const kinds = kindsFor(Array.isArray(result.input.questions) ? result.input.questions : [], result.questionKinds);
  if (kinds) return { ...result, questionKinds: kinds };
  const { questionKinds: _dropped, ...rest } = result;
  return rest;
}

function reportCommand(args: ReportArgs, io: Io): number {
  const read = io.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  let text: string;
  try {
    text = read(args.file);
  } catch {
    throw new UsageError(`Cannot read "${args.file}".`);
  }
  const saved = readResult(text);
  // The summary is derived again from the answers, so a saved result shows with the current summary rules.
  const labels = Object.fromEntries((saved.summary.perEngine ?? []).map((e) => [e.engine, e.label]));
  const result: CliResult = { ...saved, summary: summarize(saved.answers, labels) };
  io.stdout.write(`${formatCheck(result, styleFor(io.stdout, io.env))}\n`);
  if (args.html) {
    io.writeFile(args.html, renderHtml(result));
    io.stderr.write(`HTML report written to ${args.html}\n`);
  }
  return 0;
}

/** Runs one command line. Returns the exit code: 0 done, 1 failed, 2 usage error or not confirmed. */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  let keyForErrors: string | null = null;
  try {
    const args = parse(argv);
    if (args.command === "version") {
      io.stdout.write(`${VERSION}\n`);
      return 0;
    }
    if (args.command === "help") {
      io.stdout.write(HELP);
      return 0;
    }
    if ("keyFile" in args) {
      try {
        // The first read warns once when others can read the key file; later reads stay quiet.
        keyForErrors = loadKey({ keyFile: args.keyFile, env: io.env, mode: io.fileMode, warn: (message) => io.stderr.write(`${message}\n`) });
      } catch {
        keyForErrors = null;
      }
    }
    if (args.command === "mcp") {
      if (keyForErrors === null) io.stderr.write("seenstat mcp: no OpenRouter key yet (OPENROUTER_API_KEY or --key-file); tools will report this when called.\n");
      const limit = mcpMaxUsd(io.env);
      if (limit.invalid) io.stderr.write(`seenstat mcp: SEENSTAT_MCP_MAX_USD must be a positive number of USD; using ${limit.maxUsd} USD.\n`);
      await startMcpServer({ key: () => loadKey({ keyFile: args.keyFile, env: io.env, mode: io.fileMode }), sandbox: args.sandbox, sandboxModel: sandboxModel(io.env), maxUsd: limit.maxUsd });
      return -1; // keeps running until stdin closes
    }
    if (args.command === "report") return reportCommand(args, io);
    if (args.command === "questions") return await questionsCommand(args, io);
    return await check(args, io);
  } catch (error) {
    if (error instanceof UsageError || error instanceof InvalidDomainError) {
      io.stderr.write(`${error.message}\nRun seenstat --help for usage.\n`);
      return 2;
    }
    if (error instanceof KeyError) {
      io.stderr.write(`${error.message}\n`);
      return 2;
    }
    const message = withoutKey(error instanceof Error ? error.message : String(error), keyForErrors);
    const spent = error instanceof QuestionsError && error.costUsd > 0 ? ` Spent ${usd(error.costUsd)}.` : "";
    io.stderr.write(`seenstat: ${message}${spent}\n`);
    return 1;
  }
}

export function processIo(signal: AbortSignal): Io {
  return {
    stdout: process.stdout,
    stderr: process.stderr,
    stdinIsTTY: process.stdin.isTTY === true,
    env: process.env,
    confirm: defaultConfirm,
    writeFile: (path, content) => writeFileSync(path, content, "utf8"),
    signal,
  };
}
