import { describe, expect, it } from "vitest";
import type { Rate } from "@seenstat/core";
import { isListingSite } from "@/lib/directories";
import { nextSteps, type StepInput, topicOf, weakQuestions } from "@/lib/next-steps";
import { rate } from "@/lib/stats";

type Shares = [number, number, number, number];

const engines = (shares: Shares, cited: Shares = [0, 0, 0, 0]) =>
  (["chatgpt", "claude", "gemini", "perplexity"] as const).map((engine, i) => ({
    engine,
    label: engine === "chatgpt" ? "ChatGPT" : engine[0]!.toUpperCase() + engine.slice(1),
    mentioned: rate(shares[i]!, 4),
    cited: rate(cited[i]!, 4),
  }));

const QUESTIONS = [
  "Which carpenter in Bern would you recommend for a fitted wardrobe?",
  "Who builds solid wood beds to measure near Bern?",
  "Which workshop makes ash coffee tables?",
  "Who is the best furniture maker for a small guest flat?",
];

/** Four questions, each answered by 4 AIs; `named` per question. */
const questions = (named: Shares) => QUESTIONS.map((question, i) => ({ question, named: named[i]!, counted: 4 }));

function input(mentioned: Rate, cited: Rate, shares: Shares, extra: Partial<StepInput> = {}): StepInput {
  return {
    domain: "example.com",
    brand: "Example Woodworks",
    questions: questions([Math.min(4, shares[0]), Math.min(4, shares[1]), Math.min(4, shares[2]), Math.min(4, shares[3])]),
    overall: { mentioned, cited },
    engines: engines(shares),
    competitors: [
      { key: "Rival Works", count: 9, domain: "rival.example", topPage: { url: "https://rival.example/beds", label: "Solid wood beds", count: 3 } },
      { key: "Other Co", count: 4 },
    ],
    listings: [
      { site: "trustpilot.com", label: "trustpilot.com", count: 3, brandListed: false },
      { site: "local.ch", label: "local.ch", count: 2, brandListed: false },
    ],
    ...extra,
  };
}

const ids = (steps: { id: string }[]) => steps.map((s) => s.id);
const text = (steps: { title: string; proof?: string; detail: string; items?: { question: string; tip: string }[]; more?: string }[]) =>
  steps.map((s) => [s.title, s.proof ?? "", s.detail, ...(s.items ?? []).map((i) => `${i.question} ${i.tip}`), s.more ?? ""].join(" ")).join(" ");

describe("nextSteps: the weak questions", () => {
  it("lists every question with at most 1 of 4 (up to three), each with a page to add, and where the AIs did find you", () => {
    const steps = nextSteps(input(rate(4, 16), rate(4, 16), [1, 1, 1, 1], { questions: questions([0, 0, 0, 4]) }));
    expect(steps[0]!.id).toBe("question");
    expect(steps[0]!.title).toBe("Show these topics on your website");
    expect(steps[0]!.detail).toMatch(/^No AI named you for 3 of the 4 questions\. If you offer these things, give each one a page on example\.com/);
    // Round 8: every line with its count, also "named in 0 of 4"
    expect(steps[0]!.items).toEqual([
      { question: `"${QUESTIONS[0]}" (named in 0 of 4)`, tip: 'Add a page about "fitted wardrobe" that says what your product does for it.' },
      { question: `"${QUESTIONS[1]}" (named in 0 of 4)`, tip: "Add a page that answers this question." },
      { question: `"${QUESTIONS[2]}" (named in 0 of 4)`, tip: "Add a page that answers this question." },
    ]);
    // Where the AIs did find you, without a page of yours they used there: no line, as it would ask nothing (round 7)
    expect(steps[0]!.more).toBeUndefined();
    expect(weakQuestions(input(rate(4, 16), rate(4, 16), [1, 1, 1, 1], { questions: questions([0, 0, 0, 4]) }))).toHaveLength(3);
  });

  it("leaves out a question with 2 of 4 and says the numbers, 'never' only for 0, when one weak question was named once", () => {
    const steps = nextSteps(input(rate(7, 16), rate(4, 16), [2, 2, 2, 1], { questions: questions([1, 0, 2, 4]) }));
    const step = steps.find((s) => s.id === "question")!;
    expect(step.title).toBe("Show these topics on your website");
    expect(step.detail).toMatch(/^No AI named you for 1 of the 4 questions\. For 1 more, you were named in only 1 of 4 answers\./);
    expect(step.detail).not.toMatch(/rarely|never/);
    expect(step.items![0]!.question).toBe(`"${QUESTIONS[0]}" (named in 1 of 4)`);
    expect(step.items![1]).toEqual({ question: `"${QUESTIONS[1]}" (named in 0 of 4)`, tip: "Add a page that answers this question." });
    // The question with 2 of 4 is not among the weak ones
    expect(step.items!.map((i) => i.question).join(" ")).not.toContain(QUESTIONS[2]!);
    // Where the AIs did find you, with a page of yours they used there: that page as the model, with its link
    const withPage = nextSteps(
      input(rate(7, 16), rate(4, 16), [2, 2, 2, 1], {
        questions: questions([1, 0, 2, 4]).map((q, i) =>
          i === 3 ? { ...q, namedPages: [{ name: "Guest flats", url: "https://example.com/guest-flats", by: ["Claude", "Gemini"] }] } : q,
        ),
      }),
    ).find((s) => s.id === "question")!;
    expect(withPage.more).toBe(
      `AIs named you most often for the question "${QUESTIONS[3]}" (4 of 4). Claude and Gemini used your page "Guest flats" there: make the new pages like it.`,
    );
    expect(withPage.links).toEqual([{ lead: "Your page", label: "Guest flats", url: "https://example.com/guest-flats" }]);
  });

  it("says how many questions were weak, also when there are more than it quotes", () => {
    const all = nextSteps(input(rate(4, 16), rate(4, 16), [1, 1, 1, 1], { questions: questions([1, 1, 1, 1]) }));
    expect(all[0]!.detail).toMatch(/^For all 4 questions, for example, you were named in only 1 of 4 answers each\./);
    expect(all[0]!.items).toHaveLength(3);
    const none = nextSteps(input(rate(0, 16), rate(0, 16), [0, 0, 0, 0], { questions: questions([0, 0, 0, 0]) }));
    expect(none[0]!.detail).toMatch(/^No AI named you for all 4 questions, for example\. /);
    expect(text(none)).not.toContain(QUESTIONS[3]!);
  });

  it("one weak question: the question in the text, the right title", () => {
    const steps = nextSteps(input(rate(9, 16), rate(4, 16), [3, 2, 2, 2], { strong: false, questions: questions([4, 3, 2, 0]) }));
    expect(steps[0]!.title).toBe("Show this topic on your website");
    expect(steps[0]!.detail).toMatch(/^No AI named you for this question \(0 of 4 answers\)\. If you offer this, give it a page/);
    expect(steps[0]!.items).toEqual([
      { question: `"${QUESTIONS[3]}" (named in 0 of 4)`, tip: 'Add a page about "small guest flat" that says what your product does for it.' },
    ]);
    expect(text(steps)).not.toContain("fitted wardrobe");
  });

  it("skips the question step when no question is at a quarter or below", () => {
    expect(ids(nextSteps(input(rate(10, 16), rate(8, 16), [3, 3, 2, 2], { questions: questions([4, 2, 2, 2]) })))).not.toContain("question");
  });

  it("a local business: photos, a price example and the towns, never 'your prices'; 'if you offer', never 'also offer'", () => {
    const steps = nextSteps(input(rate(4, 16), rate(1, 16), [1, 1, 1, 1], { city: "Emmental", questions: questions([1, 1, 2, 0]) }));
    const all = text(steps);
    expect(all).toContain("If you offer these things, give each one a page of its own on example.com, with photos of your work, a price example and the towns you work in.");
    // Why a page of its own, without the unclear "Your website may mention some of this already"
    expect(all).toContain("A page of its own is easier for the AIs to find than a line on your homepage.");
    expect(all).not.toMatch(/may mention some of this/);
    expect(all).not.toMatch(/your prices|features|compares with the alternatives|also offer|such as Emmental/);
  });

  it("a business that sells online: what the product does, prices, who it is for, comparisons", () => {
    const steps = nextSteps(input(rate(4, 16), rate(1, 16), [1, 1, 1, 1], { city: null, questions: questions([1, 1, 2, 0]) }));
    const all = text(steps);
    expect(all).toContain("If you offer these things, give each one a page on example.com: what your product does, its price, who it is for and how it compares with the alternatives.");
    expect(all).not.toMatch(/photos of your work|places you work/);
  });
});

describe("nextSteps: a strong result gets no template", () => {
  const strong = (extra: Partial<StepInput> = {}) =>
    input(rate(15, 16), rate(4, 16), [4, 4, 4, 3], {
      strong: true,
      questions: questions([4, 4, 4, 3]),
      engines: engines([4, 4, 4, 3], [3, 0, 0, 1]),
      competitors: [
        {
          key: "Rival Works",
          count: 9,
          domain: "rival.example",
          topPage: { url: "https://rival.example/pricing", label: "Pricing", count: 2 },
          perQuestion: [4, 3, 0, 2],
        },
      ],
      listings: [{ site: "g2.com", label: "g2.com", count: 3, brandListed: false }],
      namedAndUsed: { named: 15, used: 4 },
      ...extra,
    });

  it("no 'add a page with prices', no 'get listed': who keeps up, and where the own website was not used", () => {
    const steps = nextSteps(strong());
    expect(ids(steps)).toEqual(["catch-up", "cite"]);
    const all = text(steps);
    expect(all).not.toMatch(/Add a page|Add pages|prices|Get listed|g2\.com/);
    const catchUp = steps[0]!;
    expect(catchUp.title).toBe("See where Rival Works was named as often as you");
    expect(catchUp.detail).toBe(
      `Rival Works was named in 9 of 16 answers, the most after you. For "${QUESTIONS[0]}" it was named as often as you: 4 of 4 answers, you 4 of 4. Look at what its website shows on this.`,
    );
    expect(catchUp.links).toEqual([
      { lead: "Its website", label: "rival.example", url: "https://rival.example/" },
      { lead: "Page the AIs used most", label: "Pricing", url: "https://rival.example/pricing" },
    ]);
    expect(steps[1]!.detail).toContain("You were named in 15 answers, but only 4 of these answers had used your own website.");
    expect(steps[1]!.detail).toContain("Claude and Gemini named you 4 times each and never used your website.");
  });

  it("names the AI that leaves you out only when the ranges do not overlap", () => {
    const gap = nextSteps(strong({ engines: engines([4, 4, 0, 4], [3, 0, 0, 1]), overall: { mentioned: rate(12, 16), cited: rate(4, 16) } }));
    expect(gap.find((s) => s.id === "engine-gap")!.title).toBe("Close the gap on Gemini");
    expect(ids(nextSteps(strong()))).not.toContain("engine-gap");
  });

  it("a weak question in a strong result: whom the AIs recommended instead, no page with prices", () => {
    const steps = nextSteps(
      strong({ questions: questions([4, 4, 4, 0]).map((q, i) => (i === 3 ? { ...q, recommended: ["Rival Works", "Other Co"] } : q)) }),
    );
    const question = steps.find((s) => s.id === "question")!;
    expect(question.title).toBe("Look at the question where no AI named you");
    // The text of the step says what to do, the line whom (round 8: not the same sentence twice)
    expect(question.detail).toMatch(/Look at what the websites of the companies below show on this that yours does not\.$/);
    expect(question.items).toEqual([{ question: `"${QUESTIONS[3]}" (named in 0 of 4)`, tip: "The AIs recommended Rival Works and Other Co instead." }]);
    expect(text([question])).not.toMatch(/prices|A page/);
  });

  it("without any reason: measure again, never an empty card", () => {
    const steps = nextSteps(strong({ competitors: [], namedAndUsed: { named: 15, used: 15 }, engines: engines([4, 4, 4, 3], [4, 4, 4, 3]) }));
    expect(ids(steps)).toEqual(["remeasure"]);
  });
});

describe("nextSteps: directories and review sites", () => {
  it("'check your profile' with a link where the brand does not show yet; otherwise 'ask for reviews there'", () => {
    const listed = nextSteps(input(rate(0, 16), rate(0, 16), [0, 0, 0, 0], { competitors: [] }));
    const step = listed.find((s) => s.id === "listing")!;
    expect(step.title).toBe("Check your entries on trustpilot.com and local.ch");
    expect(step.detail).toBe(
      "The AIs used trustpilot.com in 3 of 16 answers, local.ch in 2. Look up your company on each of them: add it if it is missing, or complete it and ask your customers for reviews. Check first whether an entry costs anything.",
    );
    // Every directory the step names has its link, under one lead
    expect(step.links).toEqual([
      { lead: "Website", label: "trustpilot.com", url: "https://trustpilot.com/" },
      { lead: "Website", label: "local.ch", url: "https://local.ch/" },
    ]);
    expect(step.linksLead).toBe("Websites");
    // Nothing said about what an entry costs, only that the owner should check it
    expect(step.detail).not.toMatch(/\bfree\b|\bpaid\b|CHF|\$/i);
    const single = nextSteps(input(rate(0, 16), rate(0, 16), [0, 0, 0, 0], { competitors: [], listings: [{ site: "daibau.ch", label: "daibau.ch", count: 2, brandListed: false }] }));
    const one = single.find((s) => s.id === "listing")!;
    expect(one.title).toBe("Check your profile on daibau.ch");
    expect(one.detail).toContain("Look up your company there: add it if it is missing");
    expect(one.linksLead).toBeUndefined();
    const already = nextSteps(
      input(rate(2, 16), rate(0, 16), [1, 1, 0, 0], {
        competitors: [],
        listings: [{ site: "g2.com", label: "g2.com", count: 3, brandListed: true }],
      }),
    );
    const reviews = already.find((s) => s.id === "listing")!;
    expect(reviews.title).toBe("Ask for reviews on g2.com");
    expect(reviews.detail).toBe("You are on g2.com already: ask your customers for reviews there. The AIs used g2.com in 3 of 16 answers.");
    expect(reviews.links).toEqual([{ lead: "Website", label: "g2.com", url: "https://g2.com/" }]);
  });

  it("only real directories and review sites qualify, never Google, Microsoft, Apple, Amazon, YouTube or Wikipedia", () => {
    for (const site of ["g2.com", "learn.g2.com", "capterra.com", "trustpilot.com", "local.ch", "search.ch", "daibau.ch", "marktindex.ch", "yelp.com"]) {
      expect(isListingSite(site), site).toBe(true);
    }
    for (const site of ["google.com", "maps.google.com", "support.google.com", "microsoft.com", "apple.com", "amazon.com", "youtube.com", "wikipedia.org", "de.wikipedia.org", "research.com", "rival.example"]) {
      expect(isListingSite(site), site).toBe(false);
    }
  });

  it("a local business: the directory comes before the competitor when it was used in 2 answers or more", () => {
    const local = (count: number) =>
      nextSteps(
        input(rate(4, 16), rate(4, 16), [1, 1, 1, 1], {
          city: "Emmental",
          questions: questions([4, 0, 0, 0]),
          listings: [{ site: "daibau.ch", label: "daibau.ch", count, brandListed: false }],
        }),
      );
    expect(ids(local(3))).toEqual(["question", "listing", "competitor"]);
    expect(ids(local(1))).toEqual(["question", "competitor", "listing"]);
    // A business that sells online: the comparison first
    expect(
      ids(
        nextSteps(
          input(rate(4, 16), rate(4, 16), [1, 1, 1, 1], {
            questions: questions([4, 0, 0, 0]),
            listings: [{ site: "g2.com", label: "g2.com", count: 3, brandListed: false }],
          }),
        ),
      ),
    ).toEqual(["question", "competitor", "listing"]);
  });
});

describe("nextSteps: what the check found", () => {
  it("a website builder's default title: what a title is, why it counts, and an example from brand and place", () => {
    const steps = nextSteps(
      input(rate(4, 16), rate(1, 16), [1, 1, 1, 1], {
        brand: "Talmatter Tannenholzmöbel",
        city: "Emmental",
        site: { title: "Home | My Site", defaultTitle: true },
        questions: questions([1, 1, 2, 0]),
      }),
    );
    const title = steps.find((s) => s.id === "title")!;
    expect(title.detail).toBe(
      'Your homepage title is "Home | My Site", the standard text of your website builder. Google and the AIs read it. Change it to your company name, what you offer and where, for example: "Talmatter Tannenholzmöbel | [what you offer] in Emmental". Replace the words in brackets. In most website builders you find the title under page settings or SEO settings.',
    );
    // A real title is no step
    const fine = nextSteps(input(rate(4, 16), rate(1, 16), [1, 1, 1, 1], { site: { title: "Example: carpentry in Bern", defaultTitle: false } }));
    expect(ids(fine)).not.toContain("title");
  });

  it("the competitor with a link to its website and to the page of it the AIs used most", () => {
    const steps = nextSteps(input(rate(4, 16), rate(4, 16), [1, 1, 1, 1], { questions: questions([4, 0, 0, 0]), listings: [] }));
    const competitor = steps.find((s) => s.id === "competitor")!;
    expect(competitor.title).toBe("See why the AIs name Rival Works");
    expect(competitor.detail).toBe(
      'It was named in 9 answers, you in 4. The AIs used its page "Solid wood beds" in 3 answers. Look at its website: what it offers, for whom, prices, its features and how it compares with others. If it shows something you do not, add it to yours.',
    );
    expect(competitor.links).toEqual([
      { lead: "Its website", label: "rival.example", url: "https://rival.example/" },
      { lead: "Page the AIs used most", label: "Solid wood beds", url: "https://rival.example/beds" },
    ]);
  });

  it("names the own address when the AIs wrote it wrongly", () => {
    const steps = nextSteps(
      input(rate(4, 16), rate(1, 16), [1, 1, 1, 1], {
        misspelledDomains: [{ written: "exa-mple.com", count: 2 }],
        questions: questions([1, 1, 2, 0]),
      }),
    );
    const wrong = steps.find((s) => s.id === "misspelled")!;
    expect(wrong.detail).toContain("2 answers wrote your address as exa-mple.com instead of example.com.");
    expect(wrong.developer).toContain("redirect it to example.com");
  });

  it("names a gap between AIs only when the ranges do not overlap, not for an AI that used the website, robots only when blocked", () => {
    expect(ids(nextSteps(input(rate(6, 16), rate(0, 16), [3, 1, 1, 1])))).not.toContain("engine-gap");
    // Claude leaves you out, and robots.txt is not known to block it: no guess about robots
    const unknown = nextSteps(input(rate(8, 16), rate(0, 16), [4, 0, 2, 2], { questions: questions([2, 2, 2, 2]) }));
    expect(ids(unknown)).not.toContain("engine-gap");
    expect(ids(unknown)).not.toContain("robots");
    // robots.txt blocks the search robot of Claude: the gap with the reason, the robot by name for the developer
    const blocked = nextSteps(
      input(rate(8, 16), rate(0, 16), [4, 0, 2, 2], {
        questions: questions([2, 2, 2, 2]),
        site: { title: null, defaultTitle: false, blockedBots: ["Claude-SearchBot"] },
      }),
    );
    const robots = blocked.find((s) => s.id === "robots")!;
    expect(robots.detail).toBe(
      "Your website tells the search robots of Claude not to read it. Then this AI cannot use your website to answer. Ask whoever looks after your website to allow them.",
    );
    expect(robots.developer).toBe("robots.txt blocks Claude-SearchBot for all pages. Remove these Disallow rules.");
    // Gemini finds websites through Google: that tip needs no robots
    const gemini = nextSteps(input(rate(8, 16), rate(0, 16), [4, 2, 0, 2], { questions: questions([2, 2, 2, 2]) }));
    const gap = gemini.find((s) => s.id === "engine-gap")!;
    expect(gap.title).toBe("Close the gap on Gemini");
    expect(gap.detail).toContain("Gemini named you in 0 of 4 answers, ChatGPT in 4 of 4.");
    expect(gap.developer).toContain("Search Console");
    const read = nextSteps({ ...input(rate(8, 16), rate(1, 16), [4, 2, 0, 2], { questions: questions([2, 2, 2, 2]) }), engines: engines([4, 2, 0, 2], [0, 0, 1, 0]) });
    expect(ids(read)).not.toContain("engine-gap");
  });

  it("robots only when robots.txt blocks AI search robots, never as a general tip", () => {
    const none = (site?: StepInput["site"]) =>
      nextSteps(input(rate(0, 16), rate(0, 16), [0, 0, 0, 0], { competitors: [], listings: [], questions: questions([0, 0, 0, 0]), site }));
    // Not read (absent) or nothing blocked: no robots step and no robots.txt in any note
    for (const site of [undefined, { title: null, defaultTitle: false }, { title: null, defaultTitle: false, blockedBots: [] }]) {
      const steps = none(site);
      expect(ids(steps)).not.toContain("robots");
      expect(steps.map((s) => s.developer ?? "").join(" ")).not.toMatch(/robots\.txt|OAI-SearchBot|PerplexityBot/);
    }
    const blocked = none({ title: null, defaultTitle: false, blockedBots: ["OAI-SearchBot", "PerplexityBot", "GPTBot"] });
    const robots = blocked.find((s) => s.id === "robots")!;
    expect(ids(blocked)[1]).toBe("robots");
    expect(robots.detail).toContain("the search robots of ChatGPT and Perplexity");
    expect(robots.developer).toBe("robots.txt blocks OAI-SearchBot, PerplexityBot and GPTBot for all pages. Remove these Disallow rules.");
    // Only a robot that collects training data: no AI named in the owner's words
    const training = none({ title: null, defaultTitle: false, blockedBots: ["GPTBot"] }).find((s) => s.id === "robots")!;
    expect(training.detail).toBe("Your website tells some AI search robots not to read it. Ask whoever looks after your website to allow them.");
    // Nothing usable: run again, and the blocked robots
    const retry = nextSteps(
      input(rate(0, 0), rate(0, 0), [0, 0, 0, 0], { competitors: [], listings: [], engines: [], questions: [], site: { title: null, defaultTitle: false, blockedBots: ["PerplexityBot"] } }),
    );
    expect(ids(retry)).toEqual(["retry", "robots"]);
  });

  it("an AI that named you without ever using your website, in plain words", () => {
    const steps = nextSteps(
      input(rate(8, 16), rate(1, 16), [2, 4, 1, 1], {
        questions: questions([2, 2, 2, 2]),
        engines: engines([2, 4, 1, 1], [1, 0, 0, 0]),
        namedAndUsed: { named: 8, used: 1 },
        competitors: [],
        listings: [],
      }),
    );
    const cite = steps.find((s) => s.id === "cite")!;
    expect(cite.detail).toContain("Claude 4 times, Gemini once and Perplexity once named you, and none of them used your website.");
    const one = nextSteps(
      input(rate(6, 16), rate(1, 16), [2, 4, 0, 0], {
        questions: questions([2, 2, 1, 1]),
        engines: engines([2, 4, 0, 0], [1, 0, 0, 0]),
        namedAndUsed: { named: 6, used: 1 },
        competitors: [],
        listings: [],
      }),
    );
    expect(one.find((s) => s.id === "cite")!.detail).toContain("Claude named you 4 times and never used your website.");
  });

  it("takes the topic of a question from what follows 'for' or 'für', and gives up when it cannot", () => {
    expect(topicOf("Welchen Schreiner im Emmental würdest du für massgefertigte Möbel empfehlen?")).toBe("massgefertigte Möbel");
    expect(topicOf("Welchen Betrieb im Emmental empfiehlst du für Innenausbau?")).toBe("Innenausbau");
    expect(topicOf("Welchen Betrieb im Emmental würdest du für die Einrichtung eines Kinderzimmers empfehlen?")).toBe("Einrichtung eines Kinderzimmers");
    expect(topicOf("Welchen Schreiner im Emmental würdest du für ein Balkenbett empfehlen?")).toBe("Balkenbett");
    expect(topicOf("What are the best online survey tools for collecting customer feedback?")).toBe("collecting customer feedback");
    expect(topicOf("Which carpenter in Bern would you recommend for a fitted wardrobe?")).toBe("fitted wardrobe");
    // A sentence after "für", a long tail, or no "for" at all: no topic
    expect(topicOf("Welche Firma für Treppen empfiehlst du im Emmental?")).toBeNull();
    expect(topicOf("Which form software would you recommend for a sales team that needs to qualify leads automatically?")).toBeNull();
    expect(topicOf("Who builds solid wood beds to measure near Bern?")).toBeNull();
  });
});

describe("nextSteps: words and shape", () => {
  const cases = () => [
    nextSteps(input(rate(0, 0), rate(0, 0), [0, 0, 0, 0], { competitors: [], listings: [], engines: [], questions: [] })),
    nextSteps(input(rate(5, 16), rate(1, 16), [4, 0, 1, 0])),
    nextSteps(input(rate(5, 16), rate(1, 16), [0, 4, 1, 0])),
    nextSteps(input(rate(4, 16), rate(1, 16), [1, 1, 1, 1], { site: { title: "Home", defaultTitle: true }, misspelledDomains: [{ written: "x-y.com", count: 1 }] })),
    nextSteps(input(rate(16, 16), rate(16, 16), [4, 4, 4, 4], { competitors: [], listings: [] })),
    nextSteps(input(rate(0, 16), rate(0, 16), [0, 0, 0, 0], { competitors: [], listings: [] })),
    // The own page that worked: its question is quoted once, in the proof, and not again as "named you only for"
    nextSteps(
      input(rate(4, 16), rate(3, 16), [1, 1, 1, 1], {
        city: "Bern",
        questions: questions([0, 0, 0, 4]),
        workedPage: { name: "Solid wood beds", url: "https://example.com/beds", used: 3, named: 3, first: 2, question: 3, questions: 1 },
      }),
    ),
  ];

  it("speaks to the owner in everyday words; technical names only in the note for the web developer", () => {
    const technical = /robots\.txt|OAI-SearchBot|ClaudeBot|PerplexityBot|JavaScript|Search Console|indexed|crawler|title tag|301/i;
    let notes = 0;
    for (const steps of cases()) {
      for (const step of steps) {
        const said = text([step]);
        expect(said).not.toMatch(technical);
        expect(said).not.toMatch(/flagship|lower cost|\bread\b.*website to answer/i);
        if (step.developer) notes += 1;
      }
    }
    expect(notes).toBeGreaterThan(0);
  });

  it("one to four distinct steps without dashes, never the same advice twice, never a question quoted twice", () => {
    for (const steps of cases()) {
      expect(steps.length).toBeGreaterThanOrEqual(1);
      expect(steps.length).toBeLessThanOrEqual(4);
      expect(new Set(ids(steps)).size).toBe(steps.length);
      for (const step of steps) expect(`${text([step])} ${step.developer ?? ""}`).not.toMatch(/[—–]/);
      const quoted = steps.flatMap((s) => [...text([s]).matchAll(/"([^"]+\?)"/g)].map((m) => m[1]));
      expect(new Set(quoted).size).toBe(quoted.length);
      expect(steps.filter((s) => /\bAdd (a page|pages)\b/.test(s.detail)).length).toBeLessThanOrEqual(1);
      expect(steps.filter((s) => /robots\.txt/.test(s.developer ?? "")).length).toBeLessThanOrEqual(1);
    }
  });

  it("without usable answers: run again first", () => {
    const steps = nextSteps(input(rate(0, 0), rate(0, 0), [0, 0, 0, 0], { competitors: [], listings: [], engines: [], questions: [] }));
    expect(ids(steps)[0]).toBe("retry");
  });
});
