// The models of the free check, by name, from the one model table of the core.
import { type Engine, labelsFor, type Tier } from "@seenstat/core";
import { joinList } from "./format";
import { ENGINES } from "./limits";

/** "ChatGPT (GPT-6 Luna), Claude (Sonnet 5.5), Gemini (3.5 Flash-Lite) and Perplexity (Sonar Pro Search)" */
export function modelsText(tier: Tier = "cheap", engines: readonly Engine[] = ENGINES): string {
  const labels = labelsFor(tier);
  return joinList(engines.map((engine) => labels[engine]));
}
