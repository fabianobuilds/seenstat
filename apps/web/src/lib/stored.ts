// What of a CheckResult goes into the database. The answers are kept so the result page can show them, but only what the page
// needs: the text (capped), every source with url, domain, title and its number in the text when the core read one
// (MAX_SOURCES only guards against abuse: the core keeps at most 40), the counted flags, the place of the company among the
// providers (position) and the providers. The page counts the websites the AIs used from these stored sources, so every number
// there can be counted again on the page.
import type { Answer, CheckResult, Source } from "@seenstat/core";
import { providersOf, sourceIndexOf } from "./core-extra";
import { pageKey, type SourceNumbering } from "./sources";

/** Longest answer text we keep. Answers are usually far shorter; a longer one is cut and marked. */
export const MAX_ANSWER_CHARS = 12_000;
/** Sources kept per answer, in the order the AI gave them. Only a guard: the core keeps at most 40 per answer. */
export const MAX_SOURCES = 60;
const MAX_TITLE_CHARS = 160;
const MAX_ERROR_CHARS = 160;
const MAX_PROVIDERS = 20;

export const SHORTENED_MARK = "\n\n[Shortened: the rest of this answer was not stored.]";

function compactSource(source: Source, index: number | undefined): Source {
  const title = typeof source.title === "string" && source.title.trim() !== "" ? source.title.trim().slice(0, MAX_TITLE_CHARS) : null;
  return index === undefined ? { url: source.url, domain: source.domain, title } : { url: source.url, domain: source.domain, title, index };
}

/**
 * http(s) sources in the order the AI gave them, each with its number in the answer text when the core read one (`index`).
 * Never the place in the list: Perplexity may number its sources in another order than it lists them (round 5). The same page
 * with the same number (or without one) is kept once; the same page under two numbers stays twice, so both "[n]" can link.
 */
export function compactSources(sources: readonly Source[]): Source[] {
  const seen = new Set<string>();
  const out: Source[] = [];
  for (const source of sources) {
    if (typeof source?.url !== "string" || !/^https?:\/\//i.test(source.url) || out.length >= MAX_SOURCES) continue;
    const index = sourceIndexOf(source);
    const key = `${pageKey(source.url)}#${index ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(compactSource(source, index));
  }
  return out;
}

function compactText(text: string | undefined): string | undefined {
  if (typeof text !== "string") return undefined;
  return text.length > MAX_ANSWER_CHARS ? text.slice(0, MAX_ANSWER_CHARS).trimEnd() + SHORTENED_MARK : text;
}

export function compactAnswer(answer: Answer): Answer {
  const providers = providersOf(answer).slice(0, MAX_PROVIDERS);
  // An empty list is kept too: it says the core read this answer for names and found none
  const readForNames = Array.isArray((answer as { providers?: unknown }).providers);
  const out: Answer & { providers?: typeof providers } = {
    engine: answer.engine,
    model: answer.model,
    question: answer.question,
    run: answer.run,
    status: answer.status,
    mentioned: answer.mentioned,
    cited: answer.cited,
    position: answer.position,
    providerDomains: answer.providerDomains,
    sources: compactSources(answer.sources ?? []),
    costUsd: answer.costUsd,
    durationMs: answer.durationMs,
  };
  const text = compactText(answer.text);
  if (text !== undefined) out.text = text;
  if (typeof answer.error === "string") out.error = answer.error.slice(0, MAX_ERROR_CHARS);
  if (readForNames) out.providers = providers;
  return out;
}

/** Marks a stored result whose source numbers come only from the core (sources.ts, "index"). */
export type StoredNumbering = { sourceNumbers?: SourceNumbering };

/** The result as stored: everything of the core, the answers compacted, marked as numbered by the core only. */
export function compactResult(result: CheckResult): CheckResult & StoredNumbering {
  return { ...result, answers: result.answers.map(compactAnswer), sourceNumbers: "index" };
}

/** How the source numbers of a stored result were kept: "index" from round 5 on, else "legacy". */
export function sourceNumberingOf(result: CheckResult): SourceNumbering {
  return (result as CheckResult & StoredNumbering).sourceNumbers === "index" ? "index" : "legacy";
}
