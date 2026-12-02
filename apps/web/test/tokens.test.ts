import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { colorTokens, parseColorTokens } from "@/lib/tokens";

describe("design tokens", () => {
  it("the share image reads its colours from tokens.css", async () => {
    const tokens = await colorTokens();
    for (const name of ["color-bg", "color-fg", "color-muted", "color-border"]) expect(tokens[name]).toMatch(/^#[0-9a-f]{3,8}$/i);
  });

  it("only the first :root block counts", () => {
    expect(parseColorTokens(":root { --color-bg: #fff; } @media (x) { :root { --color-bg: #000; } }")).toEqual({ "color-bg": "#fff" });
  });

  it("no colour values outside tokens.css in the styles and components", () => {
    const root = path.join(import.meta.dirname, "..", "src");
    const files = [
      "app/globals.css",
      "components/check-view.tsx",
      "components/check-form.tsx",
      "components/waitlist-form.tsx",
      "components/answers-list.tsx",
      "components/example-terminal.tsx",
      "app/page.tsx",
      "app/waitlist/page.tsx",
    ];
    for (const file of files) {
      const text = readFileSync(path.join(root, file), "utf8");
      expect(text, file).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|linear-gradient|radial-gradient/i);
    }
  });
});
