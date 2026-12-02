import { describe, expect, it } from "vitest";
import { brandMatcher, highlight } from "@/lib/answer-text";

const marked = (parts: { text: string; mark?: boolean }[]) => parts.filter((p) => p.mark).map((p) => p.text);

describe("answer text", () => {
  it("marks the counted name as a whole word, any case, with possessive s, and the own domain as a whole", () => {
    const m = brandMatcher(["Linear"], "linear.app");
    expect(marked(highlight("Linear is fast. I like linear's keyboard flow, see https://linear.app/pricing.", m))).toEqual([
      "Linear",
      "linear's",
      "https://linear.app",
    ]);
    expect(marked(highlight("Nonlinear tools and Linearity are other words.", m))).toEqual([]);
    expect(marked(highlight("Docs at docs.linear.app and www.linear.app", m))).toEqual(["docs.linear.app", "www.linear.app"]);
    expect(marked(highlight("notlinear.app is someone else", m))).toEqual([]);
  });

  it("matches names with several words across extra spaces, longest first", () => {
    const m = brandMatcher(["Acme", "Acme Tools"], "acme.example");
    expect(marked(highlight("Try Acme  Tools or Acme.", m))).toEqual(["Acme  Tools", "Acme"]);
  });

  it("keeps the text as it is when there is nothing to mark", () => {
    expect(highlight("plain text", null)).toEqual([{ text: "plain text" }]);
    expect(highlight("plain text", brandMatcher([], ""))).toEqual([{ text: "plain text" }]);
  });
});
