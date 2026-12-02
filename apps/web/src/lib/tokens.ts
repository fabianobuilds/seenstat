// Reads the colour tokens of tokens.css for places that cannot use CSS variables (the share image).
import { readFile } from "node:fs/promises";
import path from "node:path";

export function parseColorTokens(css: string): Record<string, string> {
  const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  const out: Record<string, string> = {};
  for (const match of root.matchAll(/--(color-[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[match[1]!] = match[2]!.trim();
  return out;
}

let cached: Record<string, string> | null = null;

/** next.config.ts includes tokens.css in the server output; the ignore hint keeps the tracer from adding the whole project. */
export async function colorTokens(): Promise<Record<string, string>> {
  if (cached) return cached;
  const candidates = [
    path.join(process.cwd(), "src", "app", "tokens.css"),
    path.join(process.cwd(), "apps", "web", "src", "app", "tokens.css"),
  ];
  for (const file of candidates) {
    try {
      cached = parseColorTokens(await readFile(/*turbopackIgnore: true*/ file, "utf8"));
      return cached;
    } catch {
      // next candidate
    }
  }
  throw new Error("tokens.css not found");
}
