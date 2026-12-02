// Optional fields that a newer @seenstat/core may add to its contract (competitors recognised by name).
// The web app reads them defensively, so it works with results that have them and with results that do not.
import type { Answer, CheckResult, CheckSummary, Engine, QuestionSuggestion, Ranked, Source } from "@seenstat/core";

/** A provider the AI recommended in one answer, by name, with its domain when known. */
export interface ProviderMention {
  name: string;
  domain?: string;
  /** The key it is counted under in summary.competitors after the core merged spellings (Provider.key, round 7). */
  key?: string;
}

export type AnswerWithProviders = Answer & { providers?: ProviderMention[] };

export type RankedWithDomain = Ranked & { domain?: string };

/** "names": competitors counted by name across the answers. "domains": only web addresses written in the text were counted. */
export type CompetitorMethod = "names" | "domains";

export type SummaryWithMethod = CheckSummary & { competitorMethod?: CompetitorMethod };

/**
 * How the competitors of a summary were counted. A summary without the field comes from a core that only knew domains,
 * so it is treated as "domains".
 */
export function competitorMethodOf(summary: CheckSummary): CompetitorMethod {
  const method = (summary as SummaryWithMethod).competitorMethod;
  return method === "names" ? "names" : "domains";
}

/** The domain of a ranked entry when the core gave one (only for names), else null. */
export function rankedDomain(entry: Ranked): string | null {
  const domain = (entry as RankedWithDomain).domain;
  return typeof domain === "string" && domain.trim() !== "" ? domain.trim().toLowerCase() : null;
}

/** Providers of an answer when the core gave them, cleaned. Empty when absent. */
export function providersOf(answer: Answer): ProviderMention[] {
  const raw = (answer as AnswerWithProviders).providers;
  if (!Array.isArray(raw)) return [];
  const out: ProviderMention[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || typeof item.name !== "string" || item.name.trim() === "") continue;
    const domain = typeof item.domain === "string" && item.domain.trim() !== "" ? item.domain.trim().toLowerCase() : undefined;
    const rawKey = (item as { key?: unknown }).key;
    const key = typeof rawKey === "string" && rawKey.trim() !== "" ? rawKey.trim().slice(0, 200) : undefined;
    out.push({ name: item.name.trim(), ...(domain ? { domain } : {}), ...(key ? { key } : {}) });
  }
  return out;
}

// Fields of the contract of 2 December 2026, filled once the newer core is merged. Read defensively as well.

/** Kind of a question (QuestionSuggestion.questionKinds): what a customer asks first, or a special offer of this website. */
export type QuestionKind = "general" | "specialty";

/** What the web app keeps from the question step next to the core's result (QuestionSuggestion.city, .site, .questionKinds). */
export interface QuestionsStepInfo {
  /** Town or region of a local business, null for a business that sells online or everywhere. */
  city: string | null;
  /**
   * Title of the homepage, and whether it looks like the default of a website builder. Null when unknown. `blockedBots`: the AI
   * search robots robots.txt blocks (empty: none; absent: robots.txt could not be read). Round 5.
   */
  site: SiteInfo | null;
  /** Kind of each question asked, in their order. Null when the core did not say (older results, own questions). */
  kinds: QuestionKind[] | null;
  /** For each question asked, the words of the homepage it was drafted from (QuestionSuggestion.questionEvidence). Round 5. */
  evidence?: string[] | null;
}

export type StoredResult = CheckResult & { questionsStep?: QuestionsStepInfo };

/** What the homepage says about where the business is (QuestionSuggestion.site.contact, round 7). */
export interface SiteContact {
  address: boolean;
  phone: boolean;
  place: boolean;
}

export interface SiteInfo {
  title: string | null;
  defaultTitle: boolean;
  blockedBots?: string[];
  /** Absent when the core did not say (results from before round 7). */
  contact?: SiteContact;
}

/** The contact flags when all three are given as true or false; anything else reads as not known. */
export function cleanContact(value: unknown): SiteContact | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { address, phone, place } = value as { address?: unknown; phone?: unknown; place?: unknown };
  if (typeof address !== "boolean" || typeof phone !== "boolean" || typeof place !== "boolean") return undefined;
  return { address, phone, place };
}

const MAX_BOTS = 20;

/** Names of robots as robots.txt writes them ("OAI-SearchBot"); anything else is dropped. Absent stays absent. */
export function cleanBots(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const name = item.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/.test(name)) continue;
    if (!out.some((n) => n.toLowerCase() === name.toLowerCase())) out.push(name);
    if (out.length >= MAX_BOTS) break;
  }
  return out;
}

const cleanText = (value: unknown, max = 200): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim().replace(/\s+/g, " ").slice(0, max) : null;

function cleanSite(value: unknown): QuestionsStepInfo["site"] {
  if (!value || typeof value !== "object") return null;
  const site = value as { title?: unknown; defaultTitle?: unknown; blockedBots?: unknown; contact?: unknown };
  const bots = cleanBots(site.blockedBots);
  const contact = cleanContact(site.contact);
  return {
    title: cleanText(site.title),
    defaultTitle: site.defaultTitle === true,
    ...(bots ? { blockedBots: bots } : {}),
    ...(contact ? { contact } : {}),
  };
}

/** The kinds of the first `count` questions, or null unless every one of them has a known kind. */
/** The homepage words behind each question, one per question asked, at most 200 characters each; null when not given. */
export function cleanEvidence(value: unknown, count: number): string[] | null {
  if (!Array.isArray(value) || count <= 0 || value.length < count) return null;
  const items = value.slice(0, count);
  if (!items.every((e) => typeof e === "string" && e.trim() !== "")) return null;
  return items.map((e) => {
    const text = (e as string).replace(/\s+/g, " ").trim();
    return text.length > 200 ? `${text.slice(0, 199)}…` : text;
  });
}

export function cleanKinds(value: unknown, count: number): QuestionKind[] | null {
  if (!Array.isArray(value) || count <= 0 || value.length < count) return null;
  const kinds = value.slice(0, count);
  return kinds.every((k) => k === "general" || k === "specialty") ? (kinds as QuestionKind[]) : null;
}

/**
 * From the core's suggestion, as stored with the result. `asked` is the number of questions that were really asked (the first
 * ones of the suggestion), so the kinds stay in step with them.
 */
export function questionsStepFrom(suggestion: QuestionSuggestion, asked: number = suggestion.questions.length): QuestionsStepInfo {
  return {
    city: cleanText(suggestion.city, 80),
    site: cleanSite((suggestion as { site?: unknown }).site),
    kinds: cleanKinds((suggestion as { questionKinds?: unknown }).questionKinds, Math.min(asked, suggestion.questions.length)),
    evidence: cleanEvidence((suggestion as { questionEvidence?: unknown }).questionEvidence, Math.min(asked, suggestion.questions.length)),
  };
}

/** From a stored result; results from before 2 December 2026 have nothing, which reads as "online, nothing known". */
export function questionsStepOf(result: CheckResult): QuestionsStepInfo {
  const raw = (result as StoredResult).questionsStep;
  if (!raw || typeof raw !== "object") return { city: null, site: null, kinds: null, evidence: null };
  // Kinds count only when there is exactly one for every question asked
  const asked = result.input?.questions?.length ?? 0;
  const kinds = Array.isArray(raw.kinds) && raw.kinds.length === asked ? cleanKinds(raw.kinds, asked) : null;
  const evidence = Array.isArray(raw.evidence) && raw.evidence.length === asked ? cleanEvidence(raw.evidence, asked) : null;
  return { city: cleanText(raw.city, 80), site: cleanSite(raw.site), kinds, evidence };
}

export interface MisspelledDomain {
  written: string;
  count: number;
  engines: Engine[];
}

const ENGINE_SET = new Set<string>(["chatgpt", "claude", "gemini", "perplexity"]);

/** Wrongly written own addresses of a summary (CheckSummary.misspelledDomains), cleaned; empty when absent. */
export function misspelledOf(summary: CheckSummary): MisspelledDomain[] {
  const raw = (summary as { misspelledDomains?: unknown }).misspelledDomains;
  if (!Array.isArray(raw)) return [];
  const out: MisspelledDomain[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { written, count, engines } = item as { written?: unknown; count?: unknown; engines?: unknown };
    const address = cleanText(written, 120)?.toLowerCase();
    if (!address || !/^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(address)) continue;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1) continue;
    const list = Array.isArray(engines) ? engines.filter((e): e is Engine => typeof e === "string" && ENGINE_SET.has(e)) : [];
    out.push({ written: address, count, engines: [...new Set(list)] });
  }
  return out.sort((a, b) => b.count - a.count);
}

/** The number of a source in the answer text ("[13]"), when the core gave one. */
export function sourceIndexOf(source: Source): number | undefined {
  const index = (source as { index?: unknown }).index;
  return typeof index === "number" && Number.isInteger(index) && index >= 1 && index <= 999 ? index : undefined;
}
