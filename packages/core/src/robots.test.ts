import { describe, expect, it } from "vitest";
import { AI_SEARCH_BOTS, blockedBots, parseRobots, patternMatches, robotAllowed } from "./robots";

describe("blockedBots", () => {
  it("finds a robot blocked in its own group, also with other case, a version and several user-agent lines", () => {
    expect(blockedBots("User-agent: GPTBot\nDisallow: /")).toEqual(["GPTBot"]);
    expect(blockedBots("user-agent: oai-searchbot/1.3\ndisallow: /")).toEqual(["OAI-SearchBot"]);
    const several = ["User-agent: ClaudeBot", "User-agent: Claude-SearchBot", "User-Agent: PerplexityBot", "Disallow: /", "", "User-agent: *", "Allow: /"].join("\n");
    expect(blockedBots(several)).toEqual(["ClaudeBot", "Claude-SearchBot", "PerplexityBot"]);
  });

  it("uses the group for * only for robots without a group of their own", () => {
    const text = ["User-agent: *", "Disallow: /", "", "User-agent: OAI-SearchBot", "User-agent: ChatGPT-User", "Allow: /"].join("\n");
    expect(blockedBots(text)).toEqual(["GPTBot", "ClaudeBot", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User"]);
    // A star group that only closes some folders blocks no robot for "/".
    expect(blockedBots("User-agent: *\nDisallow: /app/\nDisallow: /j/\nCrawl-Delay: 5")).toEqual([]);
  });

  it("does not take a name that only starts like the robot for the robot", () => {
    // "Claude" is not ClaudeBot, "anthropic-ai" is none of them, "GPTBotX" is not GPTBot.
    expect(blockedBots("User-agent: Claude\nUser-agent: anthropic-ai\nUser-agent: GPTBotX\nDisallow: /")).toEqual([]);
  });

  it("lets the longest matching rule win and allow win a tie, whatever comes first", () => {
    // Allow before Disallow, same length: allowed.
    expect(blockedBots("User-agent: GPTBot\nAllow: /\nDisallow: /")).toEqual([]);
    expect(blockedBots("User-agent: GPTBot\nDisallow: /\nAllow: /")).toEqual([]);
    // Allow of a folder before Disallow of everything: "/" itself is blocked.
    expect(blockedBots("User-agent: GPTBot\nAllow: /blog/\nDisallow: /")).toEqual(["GPTBot"]);
    // A longer pattern that matches "/" wins: "/$" allows the homepage itself.
    expect(blockedBots("User-agent: GPTBot\nDisallow: /\nAllow: /$")).toEqual([]);
    // "*" and "/*" block like "/".
    expect(blockedBots("User-agent: GPTBot\nDisallow: /*\n\nUser-agent: ClaudeBot\nDisallow: *")).toEqual(["GPTBot", "ClaudeBot"]);
  });

  it("ignores comments, blank lines, a byte order mark, CR line ends and rules outside any group", () => {
    const text = "﻿# Robots for example.com\r\nDisallow: /\r\n\r\nUser-agent: PerplexityBot # no AI search\r\n\r\nDisallow: / # all of it\r\nUser-agent: GPTBot\r\nDisallow: # nothing\r\n";
    expect(blockedBots(text)).toEqual(["PerplexityBot"]);
    // "#" starts a comment, also inside a value: "Disallow: #/" disallows nothing.
    expect(blockedBots("User-agent: GPTBot\nDisallow: #/")).toEqual([]);
  });

  it("blocks nothing for an empty file, a file with only comments or a sitemap", () => {
    expect(blockedBots("")).toEqual([]);
    expect(blockedBots("# nothing here\n\n")).toEqual([]);
    expect(blockedBots("Sitemap: https://example.com/sitemap.xml")).toEqual([]);
  });

  it("starts a new group after a rule or another directive, and merges groups of the same robot", () => {
    const text = ["User-agent: GPTBot", "Crawl-delay: 10", "Disallow: /", "User-agent: ClaudeBot", "Allow: /", "User-agent: GPTBot", "Allow: /public"].join("\n");
    const groups = parseRobots(text);
    expect(groups.map((g) => g.agents)).toEqual([["gptbot"], ["claudebot"], ["gptbot"]]);
    expect(robotAllowed(groups, "GPTBot", "/")).toBe(false);
    expect(robotAllowed(groups, "GPTBot", "/public/page")).toBe(true);
    expect(robotAllowed(groups, "ClaudeBot", "/")).toBe(true);
  });

  it("reads a line without colon and a few misspellings Google reads as well", () => {
    expect(blockedBots("User-agent GPTBot\nDisallow /")).toEqual(["GPTBot"]);
    expect(blockedBots("User-agent: GPTBot\nDissallow: /")).toEqual(["GPTBot"]);
  });

  it("reports in a fixed order and only the robots it knows", () => {
    expect(AI_SEARCH_BOTS).toEqual(["OAI-SearchBot", "ChatGPT-User", "GPTBot", "ClaudeBot", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User"]);
    expect(blockedBots("User-agent: Perplexity-User\nUser-agent: Claude-User\nUser-agent: Googlebot\nDisallow: /")).toEqual(["Claude-User", "Perplexity-User"]);
  });
});

describe("patternMatches", () => {
  it("matches from the start, with * for any run of characters and $ at the end", () => {
    expect(patternMatches("/", "/")).toBe(true);
    expect(patternMatches("/app/", "/")).toBe(false);
    expect(patternMatches("/*.pdf$", "/files/a.pdf")).toBe(true);
    expect(patternMatches("/*.pdf$", "/files/a.pdf?x=1")).toBe(false);
    expect(patternMatches("*?articleSlug*", "/")).toBe(false);
    expect(patternMatches("/$", "/")).toBe(true);
    expect(patternMatches("/$", "/a")).toBe(false);
  });
});
