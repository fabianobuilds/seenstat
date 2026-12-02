// robots.txt: which AI search robots a website blocks. PURE.
//
// A site that blocks OAI-SearchBot or PerplexityBot in its robots.txt cannot be read by that AI's search, so the AI can hardly
// recommend it from its own pages. Read the way RFC 9309 and Google's parser read it:
//   - lines "key: value"; a comment runs from "#" to the end of the line; keys without regard to case; a byte order mark is ignored;
//   - user-agent lines in a row form a group with the rules (allow, disallow) that follow them; a user-agent line after a rule or
//     after another directive (crawl-delay, sitemap) starts a new group; rules before any user-agent line belong to no group;
//   - a robot follows every group that names its product token (compared without case, only the letters, "-" and "_" at the
//     start of the value count: "GPTBot/1.1" is GPTBot, "Claude" is not ClaudeBot), and only when there is none, the groups
//     for "*";
//   - of the rules that match a path, the one with the longest pattern wins, and allow wins a tie, whatever their order; "*"
//     matches any run of characters, "$" at the end anchors the pattern; an empty "Disallow:" allows everything.

/** The AI robots that search or fetch pages for an answer, in the order they are reported. */
export const AI_SEARCH_BOTS = ["OAI-SearchBot", "ChatGPT-User", "GPTBot", "ClaudeBot", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User"] as const;

export interface RobotsRule {
  allow: boolean;
  pattern: string;
}

export interface RobotsGroup {
  /** Product tokens in lower case, "*" for every robot. */
  agents: string[];
  rules: RobotsRule[];
}

const AGENT_KEYS: ReadonlySet<string> = new Set(["user-agent", "useragent", "user agent"]);
/** "disallow" and the misspellings Google's parser accepts as well. */
const DISALLOW_KEYS: ReadonlySet<string> = new Set(["disallow", "dissallow", "dissalow", "disalow", "diasllow", "disallaw"]);
/** Longer patterns are cut: nothing longer can matter for "/", and a huge pattern must not cost time. */
const MAX_PATTERN_CHARS = 512;
const MAX_LINES = 20_000;

/** The product token of a user-agent value: "*", or the letters, "-" and "_" at its start, in lower case. "" when none. */
function productToken(value: string): string {
  const v = value.trim();
  if (v.startsWith("*")) return "*";
  return /^[A-Za-z_-]+/.exec(v)?.[0].toLowerCase() ?? "";
}

/** Key and value of one line without its comment: "key: value", or "key value" without the colon. null for anything else. */
function keyAndValue(raw: string): { key: string; value: string } | null {
  const line = raw.replace(/#.*$/, "").trim();
  if (line === "") return null;
  const colon = line.indexOf(":");
  if (colon > 0) return { key: line.slice(0, colon).trim().toLowerCase().replace(/\s+/g, " "), value: line.slice(colon + 1).trim() };
  const parts = line.split(/\s+/);
  return parts.length === 2 ? { key: (parts[0] as string).toLowerCase(), value: parts[1] as string } : null;
}

/** The groups of a robots.txt. PURE. */
export function parseRobots(text: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  // True while the user-agent lines of the current group are read.
  let agentLines = false;
  const lines = text.replace(/^﻿/, "").split(/\r\n|\r|\n/).slice(0, MAX_LINES);
  for (const raw of lines) {
    const pair = keyAndValue(raw);
    if (!pair) continue;
    if (AGENT_KEYS.has(pair.key)) {
      if (!agentLines || !current) {
        current = { agents: [], rules: [] };
        groups.push(current);
        agentLines = true;
      }
      const token = productToken(pair.value);
      if (token !== "" && !current.agents.includes(token)) current.agents.push(token);
      continue;
    }
    agentLines = false;
    if (!current) continue;
    const allow = pair.key === "allow";
    if (!allow && !DISALLOW_KEYS.has(pair.key)) continue;
    if (pair.value !== "") current.rules.push({ allow, pattern: pair.value.slice(0, MAX_PATTERN_CHARS) });
  }
  return groups;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A pattern matches a path from its start; "*" is any run of characters, "$" at the end anchors it. PURE. */
export function patternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body.split("*").map(escapeRegExp).join(".*");
  return new RegExp(`^${source}${anchored ? "$" : ""}`, "s").test(path);
}

/** May this robot fetch the path? The longest matching pattern wins, allow wins a tie; no matching rule allows. PURE. */
export function robotAllowed(groups: readonly RobotsGroup[], robot: string, path = "/"): boolean {
  const token = robot.toLowerCase();
  const own = groups.filter((g) => g.agents.includes(token));
  const chosen = own.length > 0 ? own : groups.filter((g) => g.agents.includes("*"));
  let best: RobotsRule | null = null;
  for (const rule of chosen.flatMap((g) => g.rules)) {
    if (!patternMatches(rule.pattern, path)) continue;
    if (best === null || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow && !best.allow)) best = rule;
  }
  return best === null || best.allow;
}

/** The robots of `robots` (default AI_SEARCH_BOTS) that this robots.txt blocks for "/", in that order. PURE. */
export function blockedBots(robotsTxt: string, robots: readonly string[] = AI_SEARCH_BOTS): string[] {
  const groups = parseRobots(robotsTxt);
  return robots.filter((robot) => !robotAllowed(groups, robot, "/"));
}
