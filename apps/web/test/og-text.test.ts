import { describe, expect, it } from "vitest";
import { CHAR_EM, lines, oneLine } from "@/lib/og-text";

describe("texts of the share images", () => {
  it("sets a line with non-breaking spaces, so the renderer leaves no uneven gaps", () => {
    expect(oneLine("AI visibility  check")).toBe("AI visibility check");
    expect(oneLine("x")).toBe("x");
  });

  it("breaks running text into lines that fit the box", () => {
    const out = lines("Websites also named: atlassian.com (2), microsoft.com (2) and ones.com (2)", 440, 21);
    expect(out.length).toBeGreaterThan(1);
    for (const line of out) {
      expect(line).not.toContain(" ");
      expect(line.length).toBeLessThanOrEqual(Math.floor(440 / (21 * CHAR_EM)));
    }
    expect(out.join(" ").replace(/ /g, " ")).toBe("Websites also named: atlassian.com (2), microsoft.com (2) and ones.com (2)");
    expect(lines("averyveryverylongwordthatdoesnotfit", 50, 20)).toEqual(["averyveryverylongwordthatdoesnotfit"]);
    expect(lines("", 100, 20)).toEqual([]);
    // A non-breaking space keeps a name and its count together
    expect(lines("aaaa bbbb\u00a0(2)", 60, 20)).toEqual(["aaaa", "bbbb\u00a0(2)"]);
  });
});
