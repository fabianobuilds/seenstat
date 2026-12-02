// The example on the home page (lib/example.ts) and the stored result behind /example (lib/example-result.json) must be the
// same check: the main session replaces both with a fresh check later, and this test catches a half done swap.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { countryName } from "@seenstat/core";

// The form at the end of the page navigates with the app router, which a static render does not have
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
import ExamplePage from "@/app/example/page";
import { EXAMPLE_CHECK } from "@/lib/example";
import { EXAMPLE_RESULT, exampleView } from "@/lib/example-view";
import { measuredOn } from "@/lib/format";
import { ENGINE_NAMES } from "@/lib/limits";

describe("the example: example.ts and example-result.json are one check", () => {
  const result = EXAMPLE_RESULT;

  it("same domain, market, date, questions, duration and cost", () => {
    expect(result.input.domain).toBe(EXAMPLE_CHECK.domain);
    expect(countryName(result.input.country)).toBe(EXAMPLE_CHECK.market);
    expect(measuredOn(result.startedAt)).toBe(EXAMPLE_CHECK.date);
    expect(result.input.questions).toEqual(EXAMPLE_CHECK.questions);
    expect(result.input.questions).toHaveLength(EXAMPLE_CHECK.questionCount);
    expect(result.input.engines).toHaveLength(EXAMPLE_CHECK.ais);
    expect(result.costUsd.toFixed(2)).toBe(EXAMPLE_CHECK.costUsd);
    expect(Math.round((Date.parse(result.finishedAt) - Date.parse(result.startedAt)) / 1000)).toBe(EXAMPLE_CHECK.seconds);
  });

  it("same counts: named, per AI, own website used, competitors", () => {
    expect({ hits: result.summary.overall.mentioned.hits, total: result.summary.overall.mentioned.total }).toEqual(EXAMPLE_CHECK.named);
    expect(result.summary.overall.cited.hits).toBe(EXAMPLE_CHECK.cited);
    expect(result.summary.perEngine.map((e) => ({ name: ENGINE_NAMES[e.engine], hits: e.mentioned.hits, total: e.mentioned.total }))).toEqual(
      EXAMPLE_CHECK.rows,
    );
    expect(result.summary.competitorMethod ?? "domains").toBe(EXAMPLE_CHECK.competitorsBy);
    expect(result.summary.competitors.slice(0, EXAMPLE_CHECK.competitors.length).map((c) => ({ key: c.key, count: c.count }))).toEqual(
      EXAMPLE_CHECK.competitors,
    );
    // The answers themselves agree with the summary
    const ok = result.answers.filter((a) => a.status === "ok");
    expect(ok.filter((a) => a.mentioned)).toHaveLength(EXAMPLE_CHECK.named.hits);
    expect(ok).toHaveLength(EXAMPLE_CHECK.named.total);
  });

  it("/example shows that check with the view of a result page, marked as an example, without a database", () => {
    const view = exampleView();
    expect(view.status).toBe("done");
    expect(view.domain).toBe("typeform.com");
    expect(view.result!.overall.mentioned.hits).toBe(EXAMPLE_CHECK.named.hits);
    expect(view.result!.answers.flatMap((q) => q.answers)).toHaveLength(16);
    const html = renderToStaticMarkup(createElement(ExamplePage));
    expect(html).toContain(`<strong>Example.</strong> A real free check of ${EXAMPLE_CHECK.domain} from ${EXAMPLE_CHECK.date}`);
    expect(html).toContain("By question");
    expect(html).toContain("Open all answers");
    expect(html).toContain("Check your website");
    // No dates for a new check and no reminder on the example
    expect(html).not.toContain("Want to see if it improves?");
    expect(html).not.toContain("A new check of this website is possible");
  });
});
