// Counting for the fake engine only. Real results come summarised from @seenstat/core.
import type { Answer, CheckSummary, Engine, Rate, Ranked } from "@seenstat/core";
import { ENGINE_NAMES, ENGINES } from "./limits";

/** Wilson score interval, 95 %. */
export function wilson(hits: number, total: number): [number, number] {
  if (total === 0) return [0, 0];
  const z = 1.959963984540054;
  const p = hits / total;
  const denominator = 1 + (z * z) / total;
  const centre = (p + (z * z) / (2 * total)) / denominator;
  const margin = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denominator;
  return [Math.max(0, centre - margin), Math.min(1, centre + margin)];
}

export function rate(hits: number, total: number): Rate {
  return { hits, total, share: total === 0 ? 0 : hits / total, ci95: wilson(hits, total) };
}

function ranked(keys: string[]): Ranked[] {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Same shape as summarize() of the core: only answers with status ok count. */
export function summarizeAnswers(answers: Answer[], ownDomain: string): CheckSummary {
  const ok = answers.filter((a) => a.status === "ok");
  const perEngine = ENGINES.filter((engine) => answers.some((a) => a.engine === engine)).map((engine: Engine) => {
    const mine = ok.filter((a) => a.engine === engine);
    return {
      engine,
      label: ENGINE_NAMES[engine],
      mentioned: rate(mine.filter((a) => a.mentioned).length, mine.length),
      cited: rate(mine.filter((a) => a.cited).length, mine.length),
      medianPosition: median(mine.filter((a) => a.position !== null).map((a) => a.position!)),
    };
  });
  return {
    overall: {
      mentioned: rate(ok.filter((a) => a.mentioned).length, ok.length),
      cited: rate(ok.filter((a) => a.cited).length, ok.length),
    },
    perEngine,
    competitors: ranked(ok.flatMap((a) => [...new Set(a.providerDomains)].filter((d) => d !== ownDomain))),
    sources: ranked(ok.flatMap((a) => [...new Set(a.sources.map((s) => s.domain))].filter((d) => d !== ownDomain))),
  };
}
