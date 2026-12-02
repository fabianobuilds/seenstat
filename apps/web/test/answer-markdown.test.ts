import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnswerMarkdown } from "@/components/answer-markdown";
import { safeUrl } from "@/lib/answer-markdown";
import { brandMatcher } from "@/lib/answer-text";

const matcher = brandMatcher(["Talmatter Tannenholzmöbel"], "talmatter-tannenholzmoebel.ch");

function html(text: string, refs: [number, string][] = []): string {
  return renderToStaticMarkup(createElement(AnswerMarkdown, { text, matcher, refs: new Map(refs) }));
}

describe("answers as Markdown", () => {
  it("renders tables as tables, each cell labelled with its column heading for phones (one card per row)", () => {
    const out = html(["| Tool | Best for |", "|---|---|", "| **Todoist** | freelancers |", "| Asana | teams |"].join("\n"));
    expect(out).toContain('<div class="table-scroll"><table>');
    expect(out).toContain("<th>Tool</th>");
    expect(out).toContain('<td data-label="Tool"><strong>Todoist</strong></td>');
    expect(out).toContain('<td data-label="Best for">teams</td>');
    expect(out).not.toContain("·");
  });

  it("resolves nested emphasis and escapes, and marks the counted name inside them", () => {
    const out = html("**Ask _Talmatter Tannenholzmöbel_ first.** \\*Prices are estimates.");
    expect(out).toContain("<strong>Ask <em><mark>Talmatter Tannenholzmöbel</mark></em> first.</strong>");
    expect(out).toContain("*Prices are estimates.");
    expect(out).not.toMatch(/_Talmatter|\\\*/);
  });

  it("marks the own domain, also inside a link the AI wrote, which is shown as text only", () => {
    const out = html("See [the website](https://talmatter-tannenholzmoebel.ch/) or talmatter-tannenholzmoebel.ch.");
    expect(out).toContain('<span class="answer-link">the website</span>');
    expect(out).toContain("<mark>talmatter-tannenholzmoebel.ch</mark>");
    expect(out).not.toContain("href=\"https://talmatter-tannenholzmoebel.ch/\"");
  });

  it("links [n] to the source with that number, and leaves unknown numbers as text", () => {
    const out = html("Möbel Fluehbacher [13] and holzfux [2][99].", [
      [13, "q1-perplexity-1-s12"],
      [2, "q1-perplexity-1-s2"],
    ]);
    expect(out).toContain('<a href="#q1-perplexity-1-s12" class="cite">[13]</a>');
    expect(out).toContain('<a href="#q1-perplexity-1-s2" class="cite">[2]</a>[99]');
  });

  it("headings become bold paragraphs, so the page outline stays intact", () => {
    expect(html("## Best picks\n\ntext")).toContain('<p class="answer-heading">Best picks</p>');
  });
});

describe("answers are safe", () => {
  it("never renders raw HTML: script tags and event handlers stay out", () => {
    const out = html('<script>alert(1)</script>\n\n<img src=x onerror="alert(2)"> **bold** <b onclick="x()">b</b>');
    expect(out).not.toMatch(/<script|onerror|onclick|<img|<b /i);
    expect(out).toContain("<strong>bold</strong>");
  });

  it("drops javascript:, data: and other links, and never loads images", () => {
    const out = html(
      [
        "[click](javascript:alert(1)) [data](data:text/html;base64,PHNjcmlwdD4=) [rel](/admin) [vb](vbscript:msgbox)",
        "![tracker](https://evil.example/pixel.png) ![](data:image/svg+xml;base64,PHN2Zz4=)",
        "<https://ok.example/page> [x][1]",
        "",
        "[1]: javascript:alert(3)",
      ].join("\n"),
    );
    expect(out).not.toMatch(/javascript:|data:|vbscript:|href="\/admin"|<img|src=/i);
    // Links of the AI are text; the image shows its alt text
    expect(out).toContain('<span class="answer-link">click</span>');
    expect(out).toContain('<span class="answer-image">tracker</span>');
    expect(out).toContain('<span class="answer-link">https://ok.example/page</span>');
  });

  it("keeps only http(s) and on page anchors as link targets", () => {
    expect(safeUrl("https://a.example/x")).toBe("https://a.example/x");
    expect(safeUrl("#q1-chatgpt-1-s2")).toBe("#q1-chatgpt-1-s2");
    for (const bad of ["javascript:alert(1)", " JAVASCRIPT:x", "data:text/html,x", "/relative", "//evil.example", "#a b", "mailto:x@y.z"]) {
      expect(safeUrl(bad), bad).toBe("");
    }
  });

  it("handles a long hostile answer quickly", () => {
    const text = `${"**_[".repeat(2000)}x${"](".repeat(2000)}\n${"| a ".repeat(3000)}|\n${"<".repeat(5000)}`;
    const started = performance.now();
    const out = html(text);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(out).not.toContain("<script");
  });
});
