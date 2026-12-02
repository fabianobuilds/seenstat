import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DraftBanner } from "@/components/draft-banner";
import { AGENCY_FEATURES, agencyMonthly, AGENCY_PRICE, AGENCY_STATUS, CLIENT_LIST_PROMISE } from "@/lib/agency";
import { EXAMPLE_CHECK, exampleTexts } from "@/lib/example";
import { AGENCY_PLAN, ENGINES, QUESTION_COUNT } from "@/lib/limits";
import { modelsText } from "@/lib/models";

const SRC = path.join(import.meta.dirname, "..", "src");
const README = readFileSync(path.join(import.meta.dirname, "..", "..", "..", "README.md"), "utf8");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.(tsx?|css)$/.test(name) ? [full] : [];
  });
}

const read = (file: string) => readFileSync(path.join(SRC, file), "utf8");

describe("texts of the site", () => {
  it("no dashes as punctuation in anything the site shows", () => {
    for (const file of files(SRC)) expect(readFileSync(file, "utf8"), file).not.toMatch(/[—–]/);
  });

  it("legal pages have no gaps left", () => {
    for (const file of ["app/privacy/page.tsx", "app/imprint/page.tsx"]) {
      expect(read(file), file).not.toMatch(/to be (added|decided|completed|confirmed)/i);
      expect(read(file), file).toContain("DraftBanner");
    }
    const privacy = read("app/privacy/page.tsx");
    for (const needed of ["RESULT_KEEP_DAYS", "IP_HASH_KEEP_DAYS", "Vercel", "Neon", "OpenRouter", "OpenAI", "Anthropic", "Google", "Perplexity", "Cloudflare", "Data Privacy Framework", "standard contractual clauses", "FADP", "GDPR", "dataRegion()"]) {
      expect(privacy, needed).toContain(needed);
    }
  });

  it("the operator comes from the environment only, never from the code", () => {
    // Names of a real operator are kept out by the export check, so this test does not list them itself
    const operator = read("lib/operator.ts");
    for (const name of ["NAME", "STREET", "CITY", "COUNTRY", "REGISTER", "UID", "EMAIL"]) {
      expect(operator).toContain(`value("OPERATOR_${name}")`);
    }
  });

  it("models are named, never called lower cost or flagship", () => {
    for (const file of files(SRC)) expect(readFileSync(file, "utf8"), file).not.toMatch(/lower cost|flagship/i);
    expect(read("app/page.tsx")).toContain("Which models do you ask?");
    expect(read("app/page.tsx")).toContain('modelsText("cheap")');
  });

  it("menu and heading say the same", () => {
    expect(read("app/layout.tsx")).toContain(">How it works<");
    expect(read("app/page.tsx")).toContain("<h2>How it works</h2>");
  });

  it("the agency plan says its scope and price, all made from AGENCY_PLAN", () => {
    const features = AGENCY_FEATURES.join(" ");
    expect(features).toContain(`up to ${AGENCY_PLAN.questionsPerClient} questions of your own, asked weekly`);
    expect(features).toMatch(/competitors you choose/);
    expect(features).toMatch(/history/);
    expect(features).toContain("A monthly report as PDF with your own logo, in English and German");
    expect(AGENCY_PRICE).toBe("Planned price: CHF 49 per month, plus CHF 39 per client per month. For 10 clients that is CHF 439 per month.");
    expect(agencyMonthly(12)).toBe(49 + 12 * 39);
    expect(AGENCY_STATUS).toMatch(/^Planned/);
    expect(CLIENT_LIST_PROMISE).toBe("We never contact your clients and never use your client list for anything else.");
    // No price written anywhere else
    for (const file of ["app/page.tsx", "app/waitlist/page.tsx", "components/check-view.tsx"]) expect(read(file), file).not.toMatch(/CHF\s*\d/);
  });

  it("the draft note on the legal pages goes away with LEGAL_REVIEWED=yes", () => {
    const before = process.env.LEGAL_REVIEWED;
    try {
      delete process.env.LEGAL_REVIEWED;
      expect(renderToStaticMarkup(createElement(DraftBanner))).toContain("Draft.");
      process.env.LEGAL_REVIEWED = "yes";
      expect(renderToStaticMarkup(createElement(DraftBanner))).toBe("");
    } finally {
      if (before === undefined) delete process.env.LEGAL_REVIEWED;
      else process.env.LEGAL_REVIEWED = before;
    }
  });

  it("the home page says the same as the free check and names the models only once", () => {
    const page = read("app/page.tsx");
    expect(page).toContain("word(QUESTION_COUNT)");
    expect(page).toContain("QUESTION_COUNT * ENGINES.length");
    expect([QUESTION_COUNT, ENGINES.length]).toEqual([4, 4]);
    expect(page).not.toMatch(/official APIs|0\.19 USD/);
    expect(page).toContain("OpenRouter");
    expect(page.match(/FREE_MODELS/g)).toHaveLength(2); // defined once, used once
    expect(modelsText("cheap")).toContain("GPT-6 Luna");
    expect(page).toContain("A robot check by Cloudflare protects the form.");
    expect(page).toContain("Can I check again after I change my website?");
    expect(page).toContain("for example a competitor");
    expect(page).toContain("(IP address)");
  });

  it("the example on the home page is the real check from the README, not invented", () => {
    expect(README).toContain(`A check of ${EXAMPLE_CHECK.domain} on ${EXAMPLE_CHECK.date}`);
    expect(README).toContain(`named in ${EXAMPLE_CHECK.named.hits} of ${EXAMPLE_CHECK.named.total} answers`);
    expect(README).toContain(`cited in ${EXAMPLE_CHECK.cited}`);
    for (const row of EXAMPLE_CHECK.rows) expect(README).toMatch(new RegExp(`${row.name} \\(.*named in ${row.hits} of ${row.total} answers`));
    // A competitor counted by name may carry its site in brackets: "Jotform (jotform.com)  in 9 answers"
    for (const site of EXAMPLE_CHECK.competitors) {
      expect(README).toMatch(new RegExp(`${site.key.replace(/\./g, "\\.")}(?: \\([^)]*\\))?\\s+in ${site.count} answers`));
    }
    const s = EXAMPLE_CHECK.seconds;
    // As the command line writes it: "1m 09s"
    const duration = s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s` : `${s}s`;
    expect(README).toContain(`cost ${EXAMPLE_CHECK.costUsd} USD, ${duration}`);
    expect(README).toContain(`Counted as named: "Typeform" or the domain typeform.com`);
    for (const question of EXAMPLE_CHECK.questions) expect(README).toContain(question);
    expect(read("app/page.tsx")).not.toMatch(/invented data|bakery\.example/);
  });

  it("the example card, the share image and the home page take every number from lib/example.ts", () => {
    const t = exampleTexts(EXAMPLE_CHECK);
    // Round 8: the rating counts the general questions, as on the result page, and a tie is said as a tie
    expect(t.verdict).toBe("Often named for general questions");
    expect(t.general).toBe("General questions: named in 6 of 8 answers");
    expect(t.named).toBe("All questions: named in 14 of 16 answers");
    expect(t.rank).toBe("No other company was named more often.");
    expect(t.alsoTitle).toBe("Also recommended");
    // Never a number without its unit (round 7)
    expect(t.also).toBe("Jotform\u00a0(11\u00a0answers), Tally\u00a0(9\u00a0answers) and Fillout\u00a0(8\u00a0answers)");
    expect(t.kindNote).toBeNull();
    expect(t.cost).toBe("This check cost us 0.49 USD. For you it is free.");
    expect(t.costPerAnswers).toBe("0.49 USD for 16 answers");
    // The example is a free check: four questions, each asked to the four AIs
    expect([EXAMPLE_CHECK.kind, EXAMPLE_CHECK.questionCount, EXAMPLE_CHECK.questions.length, EXAMPLE_CHECK.ais]).toEqual(["free", 4, 4, 4]);
    // A fresh free check with names shows questions, rank and "Also recommended"
    const free = exampleTexts({
      ...EXAMPLE_CHECK,
      kind: "free",
      competitorsBy: "names",
      named: { hits: 8, total: 16 },
      general: null,
      competitors: [{ key: "Brunnhalder Schreinerei AG", count: 9 }],
      costUsd: "0.41",
    });
    expect(free.cost).toBe("This check cost us 0.41 USD. For you it is free.");
    expect(free.rank).toBe("2nd most named company, after Brunnhalder Schreinerei AG (9 of 16).");
    expect(free.alsoTitle).toBe("Also recommended");
    expect(free.kindNote).toBeNull();
    for (const file of ["components/example-terminal.tsx", "app/opengraph-image.tsx"]) {
      expect(read(file), file).toContain("exampleTexts(");
      expect(read(file), file).not.toMatch(/\b\d+ of \d+\b|0\.\d\d USD/);
    }
  });

  it("one word for the pages the AIs took their answers from: used", () => {
    const view = read("components/check-view.tsx");
    const list = read("components/answers-list.tsx");
    expect(view).toContain("Websites the AIs used");
    expect(list).toContain("Pages this AI used");
    expect(list).toContain("Used your website");
    for (const [file, text] of [["check-view", view], ["answers-list", list], ["next-steps", read("lib/next-steps.ts")]] as const) {
      expect(text, file).not.toMatch(/Pages this AI read|AIs read [a-z0-9.-]+ to answer|\bcited (in|by)\b|\bCited\b|read your (own )?website for/);
    }
    expect(read("lib/example.ts")).not.toMatch(/\bcited (in|by)\b/);
  });

  it("says the range honestly: for these questions, no forecast of the next check", () => {
    for (const file of files(SRC)) expect(readFileSync(file, "utf8"), file).not.toMatch(/next time likely|likely next time/i);
    expect(read("app/page.tsx")).not.toMatch(/could change next time/);
  });

  it("everyday words on the form, the waiting page and the footer of a result", () => {
    expect(read("components/check-form.tsx")).toContain(">Country of your customers<");
    expect(read("components/check-form.tsx")).not.toContain(">Market<");
    expect(read("app/page.tsx")).toContain("In one to two minutes");
    expect(read("app/page.tsx")).not.toContain("about a minute");
    const view = read("components/check-view.tsx");
    expect(view).toContain("This takes one to two minutes.");
    expect(view).toContain("answers in`");
    // Round 8: honest words about the models, also on the home page; never "standard model"
    expect(view).toContain("with a fast, low-cost model of each AI");
    expect(read("app/page.tsx")).toContain("A fast, low-cost model of each AI");
    for (const file of files(SRC)) expect(readFileSync(file, "utf8"), file).not.toMatch(/standard model/);
    expect(README).not.toMatch(/the models most people get/);
    for (const file of files(SRC)) expect(readFileSync(file, "utf8"), file).not.toMatch(/standard models most people use/);
    expect(view).toContain("We show every answer exactly as the AI wrote it, mistakes included.");
    expect(view).toContain("Want it removed sooner?");
    expect(view).toContain("<CheckForm />");
    expect(read("components/answers-list.tsx")).toContain('providers.join(" · ")');
  });

  it("the example card links to the full example and labels the command for developers", () => {
    const card = read("components/example-terminal.tsx");
    expect(card).toContain('href="/example"');
    // The command line writes its own questions: the same kind of check, not the same check
    expect(card).toContain("For developers, the same kind of check in the terminal:");
    expect(existsSync(path.join(SRC, "app", "example", "page.tsx"))).toBe(true);
  });

  it("icons for browsers and phones come from the one sign", () => {
    for (const file of ["app/icon.svg", "app/favicon.ico", "app/apple-icon.png"]) expect(existsSync(path.join(SRC, file)), file).toBe(true);
  });

  it("the privacy notice names how long Vercel keeps its logs, from its documentation", () => {
    const privacy = read("app/privacy/page.tsx");
    expect(privacy).not.toContain("as set by the hosting provider");
    expect(privacy).toContain("1 hour to 3 days");
  });
});

