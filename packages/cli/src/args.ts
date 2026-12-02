// Command line parsing with node:util, no dependency. PURE apart from reading a questions file.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { DEFAULT_BUDGET_USD, ENGINES, HARD_BUDGET_CAP_USD, isEngine, isTier, MAX_RUNS, MIN_RUNS, type Engine, type Tier } from "@seenstat/core";

export const VERSION = "0.1.0";

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export interface CommonArgs {
  keyFile: string | null;
  sandbox: boolean;
}

export interface CheckArgs extends CommonArgs {
  command: "check";
  domain: string;
  country: string | null;
  language: string | null;
  runs: number;
  tier: Tier;
  engines: Engine[];
  budget: number;
  questions: string[];
  /** Number of questions to draft when none are given; null = as many as the budget covers, up to 4. */
  count: number | null;
  brands: string[];
  json: boolean;
  html: string | null;
  yes: boolean;
}

export interface QuestionsArgs extends CommonArgs {
  command: "questions";
  domain: string;
  country: string | null;
  language: string | null;
  count: number;
  json: boolean;
}

export interface McpArgs extends CommonArgs {
  command: "mcp";
}

export interface ReportArgs {
  command: "report";
  file: string;
  html: string | null;
}

export type Args = CheckArgs | QuestionsArgs | McpArgs | ReportArgs | { command: "help"; topic: string | null } | { command: "version" };

export const HELP = `seenstat ${VERSION}
See how often ChatGPT, Claude, Gemini and Perplexity name a company when buyers ask them.

Usage
  seenstat check <domain> [options]      Ask buyer questions to the AIs and count how often they name the domain
  seenstat questions <domain> [options]  Draft buyer questions and show the cost estimate, measures nothing
  seenstat mcp [--key-file path]         Run as an MCP server over stdio (for Claude Code and other MCP clients)
  seenstat report <result.json>          Show a result saved with --json again, optionally --html report.html (free)

Options for check
  --country CH            Market, ISO code (default from the domain ending: .ch CH, .de DE, .co.uk GB, else US)
  --language de           Language of drafted questions (default from the country)
  --runs 1-5              Repetitions per question and AI (default 1). Answers vary, more runs narrow the range
  --tier cheap|deep       cheap: a fast, low-cost model of each AI (default); deep: the larger paid models
  --engines a,b           Any of ${ENGINES.join(", ")} (default all)
  --budget 0.50           Hard budget in USD for this check (default ${DEFAULT_BUDGET_USD.toFixed(2)}, never above ${HARD_BUDGET_CAP_USD})
  --question "..."        Your own question (repeatable). Without questions, they are drafted from the homepage
  --questions-file f.txt  One question per line (# comments and empty lines are skipped)
  --count 4               Questions to draft when none are given, 1 to 10 (default: as many as the budget covers, up to 4)
  --brand "Acme"          How the company is written in text (repeatable). Default from the homepage
  --json                  Print the full result as JSON on stdout
  --html report.html      Also write a self-contained HTML report
  --yes                   Do not ask before spending more than ${DEFAULT_BUDGET_USD.toFixed(2)} USD
  --sandbox               Free model without web search: tests the setup, measures nothing real

Options for questions
  --country, --language, --count (default 6), --json, --key-file, --sandbox

API key
  Set OPENROUTER_API_KEY, or pass --key-file <path> to a file that contains only the key.
  Never pass the key itself as an argument: it would end up in your shell history.

Examples
  seenstat questions example.com
  seenstat check example.com --budget 1 --runs 2
  seenstat check example.ch --question "Which bakery in Zurich do you recommend?" --html report.html
`;

const toNumber = (value: string | undefined, name: string): number | undefined => {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new UsageError(`${name} must be a number, got "${value}".`);
  return n;
};

/** Questions from a file: one per line, comments with # and empty lines skipped. */
export function readQuestionsFile(path: string, read: (p: string) => string = (p) => readFileSync(p, "utf8")): string[] {
  let text: string;
  try {
    text = read(path);
  } catch {
    throw new UsageError(`Cannot read the questions file "${path}".`);
  }
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"));
}

const OPTIONS = {
  country: { type: "string" },
  language: { type: "string" },
  runs: { type: "string" },
  tier: { type: "string" },
  engines: { type: "string" },
  budget: { type: "string" },
  question: { type: "string", multiple: true },
  "questions-file": { type: "string" },
  count: { type: "string" },
  brand: { type: "string", multiple: true },
  json: { type: "boolean" },
  html: { type: "string" },
  "key-file": { type: "string" },
  yes: { type: "boolean", short: "y" },
  sandbox: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

export function parse(argv: readonly string[], read?: (p: string) => string): Args {
  // A key on the command line ends up in shell history and process lists. Refuse it outright.
  if (argv.some((a) => /^--(?:api-)?key(?:=|$)/.test(a) || /sk-or-v1-/.test(a))) {
    throw new UsageError("Never pass the API key as an argument. Set OPENROUTER_API_KEY or use --key-file <path>.");
  }
  const read_ = () => parseArgs({ args: [...argv], options: OPTIONS, allowPositionals: true, strict: true });
  let parsed: ReturnType<typeof read_>;
  try {
    parsed = read_();
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message.replace(/^TypeError \[[A-Z_]+\]: /, "") : String(error));
  }
  const { values: v, positionals } = parsed;
  const [command, domain, ...rest] = positionals;
  if (v.version) return { command: "version" };
  if (v.help || command === undefined || command === "help") return { command: "help", topic: command === "help" ? (domain ?? null) : (command ?? null) };
  if (rest.length > 0) throw new UsageError(`Unexpected argument "${rest[0]}". Put questions in quotes with --question.`);

  const common: CommonArgs = { keyFile: v["key-file"] ?? null, sandbox: v.sandbox === true };

  if (command === "report") {
    if (!domain) throw new UsageError("seenstat report needs a JSON file written by seenstat check --json.");
    for (const flag of Object.keys(v)) if (flag !== "html") throw new UsageError(`--${flag} does not apply to seenstat report.`);
    return { command: "report", file: domain, html: v.html ?? null };
  }
  if (command === "mcp") {
    if (domain !== undefined) throw new UsageError("seenstat mcp takes no domain.");
    return { command: "mcp", ...common };
  }
  if (command !== "check" && command !== "questions") throw new UsageError(`Unknown command "${command}". Use check, questions, report or mcp.`);
  if (!domain) throw new UsageError(`seenstat ${command} needs a domain, e.g. seenstat ${command} example.com`);

  const count = toNumber(v.count, "--count");
  if (count !== undefined && (!Number.isInteger(count) || count < 1 || count > 10)) throw new UsageError("--count must be a whole number from 1 to 10.");

  if (command === "questions") {
    for (const flag of ["runs", "tier", "engines", "budget", "question", "questions-file", "brand", "html", "yes"] as const) {
      if (v[flag] !== undefined) throw new UsageError(`--${flag} belongs to seenstat check, not to seenstat questions.`);
    }
    return { command: "questions", domain, country: v.country ?? null, language: v.language ?? null, count: count ?? 6, json: v.json === true, ...common };
  }

  const runs = toNumber(v.runs, "--runs") ?? MIN_RUNS;
  if (!Number.isInteger(runs) || runs < MIN_RUNS || runs > MAX_RUNS) throw new UsageError(`--runs must be a whole number from ${MIN_RUNS} to ${MAX_RUNS}.`);
  const tier = v.tier ?? "cheap";
  if (!isTier(tier)) throw new UsageError('--tier must be "cheap" or "deep".');
  const engines = v.engines === undefined ? [...ENGINES] : v.engines.split(",").map((e) => e.trim().toLowerCase()).filter((e) => e !== "");
  for (const e of engines) if (!isEngine(e)) throw new UsageError(`Unknown engine "${e}". Use any of: ${ENGINES.join(", ")}.`);
  if (engines.length === 0) throw new UsageError("--engines needs at least one engine.");
  const budget = toNumber(v.budget, "--budget") ?? DEFAULT_BUDGET_USD;
  if (budget <= 0) throw new UsageError("--budget must be more than 0 USD.");
  if (budget > HARD_BUDGET_CAP_USD) throw new UsageError(`--budget can be at most ${HARD_BUDGET_CAP_USD} USD per check.`);
  const questions = [...(v.question ?? []), ...(v["questions-file"] ? readQuestionsFile(v["questions-file"], read) : [])].map((q) => q.trim()).filter((q) => q !== "");

  return {
    command: "check",
    domain,
    country: v.country ?? null,
    language: v.language ?? null,
    runs,
    tier,
    engines: engines as Engine[],
    budget,
    questions,
    count: count ?? null,
    brands: (v.brand ?? []).map((b) => b.trim()).filter((b) => b !== ""),
    json: v.json === true,
    html: v.html ?? null,
    yes: v.yes === true,
    ...common,
  };
}
