// Gemini names its sources only as redirects through vertexaisearch.cloud.google.com/grounding-api-redirect/...: the real page is
// in the Location header (302). Without resolving them every Google source would read "vertexaisearch", and "cited" would always
// be 0 for Gemini. Resolved before scoring; the original URL stays in redirectedFrom. If resolving fails, the source stays as it was.

import { sourcesFrom } from "./analyze";
import { hostOf } from "./domain";
import type { Source } from "./types";

export const REDIRECT_HOSTS: ReadonlySet<string> = new Set(["vertexaisearch.cloud.google.com"]);
export const REDIRECT_TIMEOUT_MS = 8_000;
export const REDIRECT_CONCURRENCY = 5;

export function isRedirect(url: string): boolean {
  const host = hostOf(url);
  return host !== null && REDIRECT_HOSTS.has(host);
}

export interface ResolveOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  concurrency?: number;
  signal?: AbortSignal;
}

/** Target of a redirect (Location, absolute), or null when the server does not redirect or does not answer. Never throws. */
export async function resolveRedirect(url: string, options: ResolveOptions = {}): Promise<string | null> {
  const fetchFn = options.fetch ?? fetch;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? REDIRECT_TIMEOUT_MS);
  try {
    const response = await fetchFn(url, { method: "HEAD", redirect: "manual", signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout });
    if (response.status < 300 || response.status > 399) return null;
    const location = response.headers.get("location");
    if (!location) return null;
    const absolute = new URL(location, url).toString();
    return /^https?:\/\//i.test(absolute) && hostOf(absolute) ? absolute : null;
  } catch {
    return null;
  }
}

/** Sources with resolved redirects: url and domain are the real ones, redirectedFrom keeps the old URL. Duplicates drop out. */
export async function resolveSources(sources: readonly Source[], options: ResolveOptions = {}): Promise<Source[]> {
  const result: Source[] = [...sources];
  const open = sources.map((s, i) => ({ s, i })).filter(({ s }) => isRedirect(s.url));
  if (open.length === 0) return result;
  const concurrency = Math.max(1, options.concurrency ?? REDIRECT_CONCURRENCY);
  for (let start = 0; start < open.length; start += concurrency) {
    await Promise.all(
      open.slice(start, start + concurrency).map(async ({ s, i }) => {
        const target = await resolveRedirect(s.url, options);
        if (!target) return;
        const resolved = sourcesFrom([{ url: target, title: s.title ?? null, ...(s.index !== undefined ? { index: s.index } : {}) }])[0];
        if (resolved) result[i] = { ...resolved, redirectedFrom: s.url };
      }),
    );
  }
  // Two redirects can point to the same page: the first one stays and takes a title or number only the other one had.
  const byUrl = new Map<string, Source>();
  const out: Source[] = [];
  for (const s of result) {
    const known = byUrl.get(s.url);
    if (!known) {
      const copy = { ...s };
      byUrl.set(s.url, copy);
      out.push(copy);
      continue;
    }
    if (!known.title && s.title) known.title = s.title;
    if (known.index === undefined && s.index !== undefined) known.index = s.index;
  }
  return out;
}
