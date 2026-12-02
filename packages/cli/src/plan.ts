// How many questions a budget covers. PURE.

import { SUGGEST_ESTIMATE_USD } from "@seenstat/core";

export const DEFAULT_DRAFT_COUNT = 4;

/**
 * Questions to draft when the caller brings none: as many as the budget covers after drafting, at least 1, at most `max`.
 * perQuestionUsd is the estimate for one question across all chosen engines and runs.
 */
export function questionCountForBudget(budgetUsd: number, perQuestionUsd: number, max = DEFAULT_DRAFT_COUNT): number {
  if (!(perQuestionUsd > 0)) return max;
  const fits = Math.floor((budgetUsd - SUGGEST_ESTIMATE_USD) / perQuestionUsd + 1e-9);
  return Math.max(1, Math.min(max, fits));
}
