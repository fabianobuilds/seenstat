// Plain terminal output. PURE: everything returns strings; colour only when asked for.

import { countryName, languageName, rate, type Answer, type CheckResult, type QuestionSuggestion, type Rate } from "@seenstat/core";

export type QuestionKind = "general" | "specialty";

/**
 * A check result as the command writes it with --json: the result of the core, plus the kind of each drafted question in the
 * order of input.questions ("general" or "specialty"). Questions of your own have no kind.
 */
export type CliResult = CheckResult & { questionKinds?: QuestionKind[] };

/** The kinds when they fit the questions: one valid kind per question. Otherwise none. PURE. */
export function kindsFor(questions: readonly string[], kinds: unknown): QuestionKind[] | undefined {
  if (!Array.isArray(kinds) || kinds.length !== questions.length) return undefined;
  return kinds.every((k) => k === "general" || k === "specialty") ? (kinds as QuestionKind[]) : undefined;
}

const KIND_LABEL: Readonly<Record<QuestionKind, string>> = { general: "general", specialty: "specialty" };

/** The question list, with the kind of each question when known: "  1. Which …? (general)". */
export function questionLines(questions: readonly string[], kinds: readonly QuestionKind[] | undefined, style: Style = plain): string[] {
  return questions.map((q, i) => {
    const kind = kinds?.[i];
    return `  ${i + 1}. ${q}${kind ? style.dim(` (${KIND_LABEL[kind]})`) : ""}`;
  });
}

export interface Style {
  bold: (s: string) => string;
  dim: (s: string) => string;
  green: (s: string) => string;
  red: (s: string) => string;
}

const plain: Style = { bold: (s) => s, dim: (s) => s, green: (s) => s, red: (s) => s };
const ansi = (open: number, close: number) => (s: string) => `\u001b[${open}m${s}\u001b[${close}m`;
const coloured: Style = { bold: ansi(1, 22), dim: ansi(2, 22), green: ansi(32, 39), red: ansi(31, 39) };

/** Colour only on a terminal, and never with NO_COLOR set. */
export function styleFor(stream: { isTTY?: boolean }, env: NodeJS.ProcessEnv = process.env): Style {
  return stream.isTTY && !env.NO_COLOR && env.TERM !== "dumb" ? coloured : plain;
}

export const percent = (share: number): string => `${Math.round(share * 100)}%`;
export const usd = (amount: number): string => `${amount > 0 && amount < 0.01 ? amount.toFixed(4) : amount > 0 && amount < 0.1 ? amount.toFixed(3) : amount.toFixed(2)} USD`;

export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

const pad = (s: string, width: number) => (s.length >= width ? s : s + " ".repeat(width - s.length));

/** «named in X of N answers (share, 95% range a to b)» */
export function rateLine(r: Rate, verb = "named"): string {
  if (r.total === 0) return `${verb} in 0 of 0 answers (no answers to count)`;
  const [low, high] = r.ci95;
  return `${verb} in ${r.hits} of ${r.total} answers (${percent(r.share)}, 95% range ${percent(low)} to ${percent(high)})`;
}

function failures(answers: readonly Answer[]): string[] {
  const failed = answers.filter((a) => a.status === "error" || a.status === "unclear");
  if (failed.length === 0) return [];
  const byEngine = new Map<string, { count: number; first: string }>();
  for (const a of failed) {
    const entry = byEngine.get(a.engine) ?? { count: 0, first: `${a.status === "unclear" ? "unclear: " : ""}${a.error ?? "unknown error"}` };
    entry.count += 1;
    byEngine.set(a.engine, entry);
  }
  return [...byEngine.entries()].map(([engine, e]) => `${engine}: ${e.count} failed (${e.first})`);
}

/** Answers of one question that count (status ok), and how many of them named the company. */
function namedFor(answers: readonly Answer[], question: string): Rate {
  const ok = answers.filter((a) => a.question === question && a.status === "ok");
  return rate(ok.filter((a) => a.mentioned).length, ok.length);
}

export function formatCheck(result: CliResult, style: Style = plain): string {
  const { input, summary } = result;
  const answers = result.answers;
  const kinds = kindsFor(input.questions, result.questionKinds);
  const ok = answers.filter((a) => a.status === "ok").length;
  const elapsed = Date.parse(result.finishedAt) - Date.parse(result.startedAt);
  const labelWidth = Math.max(8, ...summary.perEngine.map((e) => e.label.length)) + 2;
  const lines: string[] = [];

  lines.push(style.bold(`AI visibility of ${input.domain}`));
  lines.push(
    style.dim(
      `${countryName(input.country)}, questions in ${languageName(input.language)}, ${input.tier} tier, ${input.questions.length} question${input.questions.length === 1 ? "" : "s"} x ${input.engines.length} AI${input.engines.length === 1 ? "" : "s"} x ${input.runs} run${input.runs === 1 ? "" : "s"}`,
    ),
  );
  if (input.brandTerms.length) lines.push(style.dim(`Counted as named: ${input.brandTerms.map((t) => `"${t}"`).join(", ")} or the domain ${input.domain}`));
  lines.push("");

  for (const e of summary.perEngine) {
    const extra = [e.cited.hits > 0 ? `cited in ${e.cited.hits}` : null, e.medianPosition !== null ? `median position ${e.medianPosition}` : null].filter(Boolean).join(", ");
    const rateText = e.mentioned.hits > 0 ? style.green(rateLine(e.mentioned)) : rateLine(e.mentioned);
    lines.push(`  ${pad(e.label, labelWidth)}${rateText}${extra ? style.dim(`, ${extra}`) : ""}`);
  }
  if (summary.perEngine.length > 1) {
    const extra = summary.overall.cited.hits > 0 ? style.dim(`, cited in ${summary.overall.cited.hits}`) : "";
    lines.push(style.bold(`  ${pad("All AIs", labelWidth)}${rateLine(summary.overall.mentioned)}`) + extra);
  }
  // With both kinds of questions: general ones (what most customers ask) apart from the specialty of the business.
  if (kinds && kinds.includes("general") && kinds.includes("specialty")) {
    const byKind = (kind: QuestionKind) => {
      const rates = input.questions.filter((_, i) => kinds[i] === kind).map((q) => namedFor(answers, q));
      return rate(rates.reduce((n, r) => n + r.hits, 0), rates.reduce((n, r) => n + r.total, 0));
    };
    const width = Math.max(labelWidth, "General questions".length + 2);
    lines.push(`  ${pad("General questions", width)}${rateLine(byKind("general"))}`);
    lines.push(`  ${pad("Your specialty", width)}${rateLine(byKind("specialty"))}`);
  }

  const top = (title: string, items: ReadonlyArray<{ key: string; count: number; domain?: string }>, empty: string, withDomain = false) => {
    lines.push("", style.bold(title));
    if (items.length === 0) {
      lines.push(style.dim(`  ${empty}`));
      return;
    }
    const shown = items.slice(0, 5).map((item) => ({ ...item, label: withDomain && item.domain && item.domain !== item.key ? `${item.key} (${item.domain})` : item.key }));
    const width = Math.max(...shown.map((i) => i.label.length)) + 2;
    shown.forEach((item, i) => lines.push(`  ${i + 1}. ${pad(item.label, width)}${style.dim(`in ${item.count} answer${item.count === 1 ? "" : "s"}`)}`));
  };
  // Names when every answer was read for provider names; otherwise only providers written as a web address.
  if (summary.competitorMethod === "names") top("Recommended instead", summary.competitors, "No other providers named.", true);
  else top("Websites named instead", summary.competitors, "No other providers named with a web address.");
  top("Where the AIs read", summary.sources, "No sources returned.");

  const misspelled = summary.misspelledDomains ?? [];
  if (misspelled.length) {
    lines.push("", style.bold("Your domain written wrongly"));
    for (const m of misspelled.slice(0, 5)) lines.push(`  ${m.written}  ${style.dim(`in ${m.count} answer${m.count === 1 ? "" : "s"} (${m.engines.join(", ")}), instead of ${input.domain}`)}`);
  }

  lines.push("", style.bold("Questions"));
  questionLines(input.questions, kinds, style).forEach((line, i) => {
    const r = namedFor(answers, input.questions[i] as string);
    lines.push(line, style.dim(`     ${r.total === 0 ? "no answers counted" : `named in ${r.hits} of ${r.total}`}`));
  });

  const failed = failures(answers);
  if (failed.length) {
    lines.push("", style.red(`Failed answers (not counted)`));
    for (const f of failed) lines.push(`  ${f}`);
  }
  const skipped = answers.filter((a) => a.status === "skipped").length;
  if (result.notes?.length || skipped) {
    lines.push("", style.bold("Notes"));
    for (const n of result.notes ?? []) lines.push(`  ${n}`);
    if (skipped && !(result.notes ?? []).some((n) => n.includes("budget"))) lines.push(`  ${skipped} planned answer${skipped === 1 ? "" : "s"} not sent.`);
  }

  lines.push("", style.dim(`${ok} of ${answers.length} answers counted, cost ${usd(result.costUsd)}, ${duration(elapsed)}. AI answers vary: the 95% range shows how sure the count is.`));
  return lines.join("\n");
}

export function formatQuestions(s: QuestionSuggestion, estimate: { cheap: number; deep: number }, style: Style = plain): string {
  const lines = [
    style.bold(`Buyer questions for ${s.brand}`),
    style.dim(`${s.category}${s.city ? `, ${s.city}` : ""}, ${countryName(s.country)}, questions in ${languageName(s.language)}`),
    style.dim(`Counted as named: ${s.brandTerms.map((t) => `"${t}"`).join(", ")}`),
    "",
    ...questionLines(s.questions, kindsFor(s.questions, s.questionKinds), style),
    "",
    `Estimated cost to check these ${s.questions.length} questions once with all four AIs: ${usd(estimate.cheap)} (cheap tier), ${usd(estimate.deep)} (deep tier).`,
    style.dim(`Drafting cost ${usd(s.costUsd)}. Nothing was measured.`),
  ];
  if (s.site?.defaultTitle) lines.push(style.dim(`The homepage title ${s.site.title ? `"${s.site.title}"` : "is empty and"} looks like a website builder's default: a title with what you offer and where helps people and AIs.`));
  for (const n of s.notes ?? []) lines.push(style.dim(n));
  return lines.join("\n");
}

/** One progress line for stderr. */
export function progressLine(done: number, total: number, costUsd: number): string {
  return `${done} of ${total} answers, ${usd(costUsd)}`;
}
