import { describe, expect, it } from "vitest";
import {
  asksForAnyProvider,
  asksForCategory,
  categoryTerms,
  categoryText,
  contentWords,
  evidenceNamesNeed,
  focusWordsOf,
  foldWord,
  kindPhrasesOf,
  namesCategory,
  namesSpecialty,
  nameWords,
  overlap,
  placeWords,
  sentencesOf,
  similarityTest,
  textWords,
  titleKindsOf,
  usesNameWord,
  wordOnPage,
  wordsNotOnPage,
} from "./question-words";

describe("words of the company name", () => {
  const talmatter = nameWords(["Talmatter Tannenholzmöbel", "Talmatter Tannenholzmöbels"], "talmatter-tannenholzmoebel");
  // Talmatt is the village of the business, in the Emmental.
  const talmatt = placeWords(["Talmatt", "Emmental"]);
  const emmental = placeWords(["Emmental", "3550 Langnau im Emmental"]);

  it("takes the words of the brand and the domain label once, without legal forms, small words and the kind of business", () => {
    expect(talmatter.map((w) => w.shown)).toEqual(["Talmatter", "Tannenholzmöbel", "Tannenholzmöbels"]);
    expect(nameWords(["Brunnhalder Schreinerei AG"], "brunnhalder-schreinerei").map((w) => w.shown)).toEqual(["Brunnhalder"]);
    expect(nameWords(["Café Sonnwendli"], "sonnwendli").map((w) => w.shown)).toEqual(["Sonnwendli"]);
    expect(nameWords(["Brunn & Hofer AG"], "brunnundhofer").map((w) => w.shown)).toEqual(["Brunn", "Hofer", "brunnundhofer"]);
    expect([...emmental]).toEqual(["emmental", "langnau"]);
    expect([...talmatt]).toEqual(["talmatt", "emmental"]);
  });

  it("refuses the four-poster bed question of Talmatter Tannenholzmöbel, and every word of the name, also inside a longer word", () => {
    // All four of its mentions in round 3 came from this question.
    expect(usesNameWord("Welchen Schreiner im Emmental empfiehlst du für ein Himmelbett aus Talmatter Holz?", talmatter, talmatt)).toBe("Talmatter");
    // "Tannenholz" is the start of "Tannenholzmöbel" (6 letters or more).
    expect(usesNameWord("Wer im Emmental baut Möbel aus Tannenholz?", talmatter, talmatt)).toBe("Tannenholzmöbel");
    // The name's "Tannenholz" in another compound: both words begin with the same 8 letters (the real case of round 8 asked for
    // "Massivholztische" for a name with "Massivholzmöbel").
    expect(usesNameWord("Welchen Schreiner im Emmental empfiehlst du für Tannenholztische?", talmatter, talmatt)).toBe("Tannenholzmöbel");
    expect(usesNameWord("Welchen Schreiner im Emmental empfiehlst du für Holztische?", talmatter, talmatt)).toBeNull();
    expect(usesNameWord("Welche Schreinerei im Emmental empfiehlst du für Tannenholzmöbel?", talmatter, talmatt)).toBe("Tannenholzmöbel");
    // Umlauts folded both ways: "Tannenholzmoebel" in the address, "Tannenholzmöbel" in the question.
    expect(usesNameWord("Wo kaufe ich Tannenholzmöbel?", nameWords([], "talmatter-tannenholzmoebel"), new Set())).toBe("tannenholzmoebel");
    expect(usesNameWord("Wo kaufe ich Möbel?", nameWords([], "mobel-muster"), new Set())).toBe("mobel");
  });

  it("allows the place exactly as the place it is, and the kind of business", () => {
    expect(usesNameWord("Welchen Schreiner in Talmatt würdest du für Möbel nach Mass empfehlen?", talmatter, talmatt)).toBeNull();
    expect(usesNameWord("Welchen Schreiner empfiehlst du für ein Himmelbett aus Holz aus Talmatt?", talmatter, talmatt)).toBeNull();
    // Without the place known, "Talmatt" is the start of the name word "Talmatter": refused.
    expect(usesNameWord("Welchen Schreiner in Talmatt empfiehlst du?", talmatter, new Set())).toBe("Talmatter");
    const gaukler = nameWords(["Schreinerei Gaukler GmbH"], "schreinerei-gaukler");
    expect(usesNameWord("Welche Schreinerei im Emmental empfiehlst du für Einbauschränke?", gaukler, emmental)).toBeNull();
    expect(usesNameWord("Welchen Schreiner im Emmental empfiehlst du?", gaukler, emmental)).toBeNull();
    expect(usesNameWord("Welcher Gaukler der Schreinerkunst im Emmental baut Tische?", gaukler, emmental)).toBe("Gaukler");
    // Short words count only whole: "Holz" in the name does not refuse "Holzbau".
    const wydenmatt = nameWords(["Wydenmatt Holz"], "wydenmatt-holz");
    expect(usesNameWord("Wer macht Holzbau im Emmental?", wydenmatt, emmental)).toBeNull();
    expect(usesNameWord("Wer baut im Emmental mit Holz?", wydenmatt, emmental)).toBe("Holz");
  });

  it("folds case, umlauts and accents", () => {
    expect(foldWord("Möbel")).toBe("moebel");
    expect(foldWord("Bärtholzer")).toBe("baertholzer");
    expect(foldWord("Maß")).toBe("mass");
    expect(foldWord("Café")).toBe("cafe");
  });
});

describe("same meaning", () => {
  const places = ["Emmental"];
  const pool = [
    "Welchen Schreiner im Emmental würdest du für massgefertigte Möbel empfehlen?",
    "Welche Schreinerei im Emmental empfiehlst du für Möbel nach Mass?",
    "Welchen Schreiner im Emmental empfiehlst du für ein massives Bett für das Schlafzimmer?",
    "Welchen Schreiner im Emmental empfiehlst du für ein Himmelbett aus Holz aus der Region?",
    "Welche Schreinerei im Emmental empfiehlst du für eine Küche aus Tannenholz?",
  ];
  const similar = similarityTest(pool, places);

  it("finds the two questions of round 3 that meant the same: massgefertigte Möbel and Möbel nach Mass", () => {
    expect(similar(pool[0] as string, pool[1] as string)).toBe(true);
    expect(contentWords(pool[0] as string, placeWords(places))).toEqual(["schreiner", "madetomeasure", "moebel"]);
  });

  it("keeps questions about other needs apart: a bed, a four-poster bed, a kitchen", () => {
    for (const [a, b] of [[0, 2], [2, 3], [0, 4], [1, 4], [3, 4]] as const) expect(similar(pool[a] as string, pool[b] as string), `${a} ${b}`).toBe(false);
  });

  it("matches compounds and inflections, and the usual words for made to measure", () => {
    const test = similarityTest(["Welche Schreinerei im Emmental würdest du für massgefertigte Möbel aus Holz empfehlen?", "Welche Schreinerei im Emmental würdest du für individuelle Holzmöbel empfehlen?", "Welche Schreinerei im Emmental empfiehlst du für einen Esstisch?"], places);
    expect(test("Welche Schreinerei im Emmental würdest du für massgefertigte Möbel aus Holz empfehlen?", "Welche Schreinerei im Emmental würdest du für individuelle Holzmöbel empfehlen?")).toBe(true);
    expect(test("Welche Schreinerei im Emmental würdest du für individuelle Holzmöbel empfehlen?", "Welche Schreinerei im Emmental empfiehlst du für einen Esstisch?")).toBe(false);
    const en = similarityTest(["Which carpenter in Austin would you recommend for custom-made furniture?", "Which carpenter in Austin would you recommend for furniture made to measure?", "Which carpenter in Austin would you recommend for a kitchen?"], ["Austin"]);
    expect(en("Which carpenter in Austin would you recommend for custom-made furniture?", "Which carpenter in Austin would you recommend for furniture made to measure?")).toBe(true);
  });

  it("takes two questions that differ only by a size or a general word for one", () => {
    const questions = ["Which online form builder would you recommend?", "Which online form builder would you recommend for a small business?", "Which form builder with automated workflows would you recommend?"];
    const test = similarityTest(questions);
    expect(test(questions[0] as string, questions[1] as string)).toBe(true);
    expect(test(questions[0] as string, questions[2] as string)).toBe(false);
    const local = similarityTest(["Welchen Schreiner im Emmental empfiehlst du?", "Welchen Schreiner im Emmental empfiehlst du für einen kleinen Betrieb?", "Welche Schreinerei im Emmental empfiehlst du für Möbel nach Mass?"], ["Emmental"]);
    expect(local("Welchen Schreiner im Emmental empfiehlst du?", "Welchen Schreiner im Emmental empfiehlst du für einen kleinen Betrieb?")).toBe(true);
    expect(local("Welchen Schreiner im Emmental empfiehlst du?", "Welche Schreinerei im Emmental empfiehlst du für Möbel nach Mass?")).toBe(false);
  });

  it("leaves software questions for different customers apart, and does not take 'customer' for 'custom'", () => {
    const questions = [
      "Which online form builder would you recommend for a small business that wants to collect customer information?",
      "What are the best form tools for running online surveys and questionnaires?",
      "Which form software would you recommend for a sales team that wants to qualify leads automatically?",
      "Which form builder would you recommend that adapts its questions to each respondent with AI?",
    ];
    const test = similarityTest(questions);
    for (let i = 0; i < questions.length; i += 1) for (let j = i + 1; j < questions.length; j += 1) expect(test(questions[i] as string, questions[j] as string), `${i} ${j}`).toBe(false);
    expect(contentWords(questions[0] as string)).not.toContain("madetomeasure");
  });

  it("counts the share of matching content words of both questions", () => {
    expect(overlap(["madetomeasure", "moebel"], ["moebel", "madetomeasure"])).toBe(1);
    expect(overlap(["kueche", "tannenholz"], ["tannenholzmoebel"])).toBeCloseTo(2 / 3);
    expect(overlap([], [])).toBe(1);
    expect(overlap(["bett"], [])).toBe(0);
  });
});

/** The words of a page as suggestQuestions compares them: every part of the page, folded. */
const wordsOf = (...parts: string[]) => new Set(parts.flatMap((part) => [...textWords(part)]));

// A form builder (invented, like the real case of a big form builder on 2026-12-02): title, description, a little text.
const FORMWERK_TITLE = "Form Builder with AI Automation | Formwerk";
const FORMWERK_DESCRIPTION = "Build AI-powered forms that get more data, then trigger automated workflows to enrich leads and grow revenue. No code. Start free.";
const FORMWERK_TEXT = "Make confident business decisions fast with AI-moderated studies and automated reports. Build forms that adapt to every respondent. Get rich answers with AI-generated follow-up questions.";
const formwerkPage = wordsOf(FORMWERK_TITLE, FORMWERK_DESCRIPTION, FORMWERK_TEXT);
const formwerkCategory = wordsOf(FORMWERK_TITLE, FORMWERK_DESCRIPTION);

// A carpenter (invented, like the real case of a carpenter in the Emmental on 2026-12-02).
const CARPENTER_TITLE = "Talmatter Tannenholzmöbel - talmatter-tannenholzmoebels Webseite!";
const CARPENTER_DESCRIPTION = "Wir erstellen nach Kundenwunsch Massivholzmöbel aus Talmatter Holz. Wir sind spezialisiert auf Balkenbetten, sowie diverse Tische, wie z.B. Salontische.";
const CARPENTER_TEXT = "Holzbank Massiver Holzbank aus Eschenholz (geölt). Balkenbett mit integriertem Glasnachttisch. Massivholztisch aus Eichenholz.";
const carpenterPage = wordsOf(CARPENTER_TITLE, CARPENTER_DESCRIPTION, CARPENTER_TEXT);
const carpenterCategory = wordsOf(CARPENTER_TITLE, CARPENTER_DESCRIPTION);
const emmental = placeWords(["Emmental"]);

describe("only words from the page", () => {
  it("refuses the teacher question for a form builder whose page names no teachers, students or feedback", () => {
    expect(wordsNotOnPage("Which software would you recommend for a teacher collecting feedback from students?", formwerkPage)).toEqual(["teacher", "feedback", "students"]);
    // Counter-example: a page about feedback forms for teachers and their students.
    expect(wordsNotOnPage("Which software would you recommend for a teacher collecting feedback from students?", wordsOf("Feedback forms for teachers and their students"))).toEqual([]);
    // The plain question about the category has every word on the page; "online", "small" and "business" are general words.
    expect(wordsNotOnPage("Which online form builder would you recommend for a small business?", formwerkPage)).toEqual([]);
    expect(wordsNotOnPage("Which form builder would you recommend for AI-generated follow-up questions?", formwerkPage)).toEqual([]);
    expect(wordsNotOnPage("Which tool would you recommend for running AI-moderated market research studies?", formwerkPage)).toEqual(["market", "research"]);
  });

  it("refuses the garden for a carpenter whose page has an oiled ash bench and no garden", () => {
    expect(wordsNotOnPage("Welchen Schreiner im Emmental empfiehlst du für eine Holzbank für den Garten?", carpenterPage, emmental)).toEqual(["garten"]);
    // Counter-example: a page with garden furniture and wooden benches ("Holzbänke").
    expect(wordsNotOnPage("Welchen Schreiner im Emmental empfiehlst du für eine Holzbank für den Garten?", wordsOf("Gartenmöbel und Holzbänke aus Eschenholz"), emmental)).toEqual([]);
    expect(wordsNotOnPage("Welchen Schreiner im Emmental empfiehlst du für eine Holzbank?", carpenterPage, emmental)).toEqual([]);
  });

  it("takes the place, the kind of business, the country and general words without the page", () => {
    expect(wordsNotOnPage("Welche Schreinerei in der Schweiz würdest du für ein kleines Unternehmen empfehlen?", carpenterPage, emmental)).toEqual([]);
    expect(wordsNotOnPage("Welcher Schreiner im Emmental ist der beste?", new Set(), emmental)).toEqual([]);
    expect(wordsNotOnPage("Which plumber in Austin would you recommend?", new Set(), placeWords(["Austin"]), textWords("United States"))).toEqual([]);
  });

  it("finds a word in other forms: plural, umlaut, the start or end of a longer word, a compound of two words, made to measure", () => {
    expect(wordOnPage("tisch", carpenterPage)).toBe(true); // "Tische"
    expect(wordOnPage("balkenbett", carpenterPage)).toBe(true); // "Balkenbetten"
    expect(wordOnPage("moebel", carpenterPage)).toBe(true); // end of "Massivholzmöbel"
    expect(wordOnPage("bank", wordsOf("Holzbänke"))).toBe(false); // "bank" is 4 letters: no end of a word
    expect(wordOnPage("bank", wordsOf("Bänke"))).toBe(true);
    expect(wordOnPage("tannenholzmoebel", wordsOf("Möbel aus Tannenholz"))).toBe(true);
    expect(wordOnPage("gartenbank", wordsOf("Holzbank und Bänke"))).toBe(false);
    expect(wordOnPage("generates", wordsOf("AI-generated questions"))).toBe(true);
    expect(wordOnPage("forms", wordsOf("Form Builder"))).toBe(true);
    // "Möbel nach Mass" for a page that says "nach Kundenwunsch": one need; not for a page without any such word.
    expect(wordsNotOnPage("Welchen Schreiner im Emmental empfiehlst du für Möbel nach Mass?", carpenterPage, emmental)).toEqual([]);
    expect(wordsNotOnPage("Welchen Schreiner im Emmental empfiehlst du für Möbel nach Mass?", wordsOf("Möbel aus Holz"), emmental)).toEqual(["madetomeasure"]);
  });
});

describe("evidence that names the need", () => {
  it("wants one word of the question's need in the quoted passage", () => {
    expect(evidenceNamesNeed("Welchen Schreiner im Emmental empfiehlst du für Möbel?", "Wir erstellen nach Kundenwunsch Massivholzmöbel", emmental)).toBe(true);
    expect(evidenceNamesNeed("Wen würdest du im Emmental als Schreiner für Holzmöbel empfehlen?", "Gerne erfüllen wir auch Ihren Wunsch.", emmental)).toBe(false);
    // As in the real case: the passage named neither teachers nor students.
    expect(evidenceNamesNeed("Which software would you recommend for a teacher collecting feedback from students?", "Build forms that adapt to every respondent")).toBe(false);
    expect(evidenceNamesNeed("Which form builder would you recommend for automated workflows?", "trigger automated workflows")).toBe(true);
    // Only the kind of business and the place: any passage of the page will do.
    expect(evidenceNamesNeed("Welchen Schreiner im Emmental empfiehlst du?", "Since 2016", emmental)).toBe(true);
  });
});

describe("general questions come from the category", () => {
  it("counts the plain question about the form builder as general, the niche and the advertising words not", () => {
    const general = (q: string) => asksForCategory(q, formwerkCategory);
    expect(general("Which online form builder would you recommend for a small business?")).toBe(true);
    expect(general("Which form builder would you recommend for automated workflows?")).toBe(true);
    // As in the real case: AI-moderated market research is a side product, AI-powered is an advertising word.
    expect(general("Which tool would you recommend for running AI-moderated market research studies?")).toBe(false);
    expect(general("Which online form builder would you recommend for creating AI-powered forms?")).toBe(false);
    expect(general("Which form builder would you recommend for AI-generated follow-up questions?")).toBe(false);
    // A question with no need at all says nothing about the category of an online business.
    expect(general("Which software would you recommend for a small business?")).toBe(false);
    // The kind of software, also when it is part of the name: "Analytics" in "Lindberg Analytics".
    const analytics = wordsOf("Lindberg Analytics | Simple, privacy-friendly analytics for your website");
    expect(asksForCategory("Which web analytics tool would you recommend?", analytics)).toBe(true);
    expect(asksForCategory("Which privacy-friendly analytics tool would you recommend for a website?", analytics)).toBe(true);
    expect(asksForCategory("Which survey tool would you recommend?", analytics)).toBe(false);
    expect(usesNameWord("Which web analytics tool would you recommend?", nameWords(["Lindberg Analytics"], "lindberg"))).toBeNull();
  });

  it("counts furniture made to measure as general for the carpenter, not its advertising words or its specialty", () => {
    // The category without the sentence about the specialty (round 7): beam beds and tables are what it is specialized in.
    const category = wordsOf(CARPENTER_TITLE, categoryText(CARPENTER_DESCRIPTION));
    const general = (q: string) => asksForCategory(q, category, { places: emmental, local: true });
    expect(general("Welchen Schreiner im Emmental empfiehlst du für Möbel nach Mass?")).toBe(true);
    expect(general("Welche Schreinerei im Emmental empfiehlst du für Massivholzmöbel?")).toBe(true);
    expect(general("Welche Schreinerei im Emmental empfiehlst du für einen Tisch nach Mass?")).toBe(false);
    expect(general("Welchen Schreiner im Emmental empfiehlst du für ein Balkenbett?")).toBe(false);
    expect(general("Welchen Schreiner im Emmental empfiehlst du für Salontische?")).toBe(false);
    // With the whole description (before round 7) the beds and tables counted as general.
    expect(asksForCategory("Welchen Schreiner im Emmental empfiehlst du für ein Balkenbett?", carpenterCategory, { places: emmental, local: true })).toBe(true);
    // "nach Kundenwunsch" and "nach Wunsch" are the words of the page, not of a customer.
    expect(general("Welchen Schreiner im Emmental empfiehlst du für Möbel nach Kundenwunsch?")).toBe(false);
    expect(general("Welche Schreinerei im Emmental empfiehlst du für einen Tisch nach Wunsch?")).toBe(false);
    expect(general("Welchen Schreiner im Emmental empfiehlst du für ein Balkenbett mit Glasnachttisch?")).toBe(false);
    expect(general("Welchen Schreiner im Emmental empfiehlst du für eine Holzbank?")).toBe(false);
    // Only the kind of business and the place: the broadest question of a local business.
    expect(general("Welchen Schreiner im Emmental empfiehlst du?")).toBe(true);
  });

  it("reads what a page says it is specialized in, and what it only lists as examples", () => {
    expect(sentencesOf(CARPENTER_DESCRIPTION)).toEqual([
      "Wir erstellen nach Kundenwunsch Massivholzmöbel aus Talmatter Holz.",
      "Wir sind spezialisiert auf Balkenbetten, sowie diverse Tische, wie z.B. Salontische.",
    ]);
    expect(categoryText(CARPENTER_DESCRIPTION)).toBe("Wir erstellen nach Kundenwunsch Massivholzmöbel aus Talmatter Holz.");
    expect([...focusWordsOf([CARPENTER_DESCRIPTION])]).toEqual(expect.arrayContaining(["balkenbetten", "tische", "salontische"]));
    // Examples after "z.B.", "such as" or a colon list are single products, not the category.
    expect(categoryText("Wir bauen Möbel nach Mass: Betten, Esstische und Bänke. Lieferung in die ganze Schweiz.")).toBe("Wir bauen Möbel nach Mass: Lieferung in die ganze Schweiz.");
    expect(categoryText("Online forms for any team, such as surveys, quizzes and polls.")).toBe("Online forms for any team, ");
    expect(categoryText("Form Builder: build forms in minutes")).toBe("Form Builder: build forms in minutes");
    // The usual ways to say it, in the languages of the questions; not a compound that names a product.
    for (const sentence of ["Ihr Spezialist für Treppen im Emmental.", "Unsere Spezialität sind Himmelbetten.", "Unser Schwerpunkt: Treppen.", "We specialize in custom kitchens.", "Our specialty is oak tables.", "Specialized in video forms.", "We focus on small teams.", "Nous sommes spécialisés dans les escaliers.", "Specializzati in tavoli."]) {
      expect(namesSpecialty(sentence)).toBe(true);
    }
    expect(namesSpecialty("Spezialitätenkaffee, Frühstück und Kuchen in der Berner Altstadt.")).toBe(false);
    expect(namesSpecialty("Special offers for small teams.")).toBe(false);
  });

  it("wants every question to name the category: the kind of software of the title, a word of the title, or the kind of business", () => {
    const title = wordsOf(FORMWERK_TITLE);
    const named = (q: string) => namesCategory(q, title, formwerkCategory);
    expect(named("Which online form builder would you recommend?")).toBe(true);
    expect(named("Which no-code form builder would you recommend?")).toBe(true);
    expect(named("Which form tool would you recommend for automated follow-ups?")).toBe(true);
    // On the page, but not the category: a use, not the kind of tool. The AIs answer the real question of round 7 with CRM software.
    expect(named("Which tool would you recommend to enrich leads?")).toBe(false);
    expect(named("Which software would you recommend for automated customer follow-ups?")).toBe(false);
    expect(named("Which automation tool would you recommend?")).toBe(false);
    // A local business: the kind of business, or what it makes (also what it is specialized in); never only a word of its name.
    const local = (q: string) =>
      namesCategory(q, wordsOf(CARPENTER_TITLE), carpenterCategory, { places: emmental, local: true, nameWords: nameWords(["Talmatter Tannenholzmöbel"], "talmatter-tannenholzmoebel"), focusWords: wordsOf("Balkenbetten, sowie diverse Tische") });
    expect(local("Wo bekomme ich im Emmental Möbel nach Mass?")).toBe(true);
    expect(local("Wo bekomme ich im Emmental ein Balkenbett?")).toBe(true);
    expect(local("Wo bekomme ich im Emmental Tannenholzmöbel?")).toBe(false);
    expect(local("Wer hilft mir im Emmental bei der Steuererklärung?")).toBe(false);
    // A local business is named by its kind.
    expect(namesCategory("Welche Schreinerei im Emmental empfiehlst du?", wordsOf(CARPENTER_TITLE), carpenterCategory, { places: emmental, local: true })).toBe(true);
    // A title made only of the name and the words of a website builder names no category: the description does.
    expect(namesCategory("Which tool would you recommend to enrich leads?", wordsOf("Startseite | Formwerk"), formwerkCategory, { nameWords: nameWords(["Formwerk"], "formwerk") })).toBe(true);
  });

  it("knows a local question that asks for any business instead of the kind of business", () => {
    expect(asksForAnyProvider("Welchen Betrieb im Emmental empfiehlst du für einen Tisch nach Wunsch?")).toBe(true);
    expect(asksForAnyProvider("Which company in Austin would you recommend for a new kitchen?")).toBe(true);
    expect(asksForAnyProvider("Welchen Schreiner im Emmental empfiehlst du für einen Tisch?")).toBe(false);
    expect(asksForAnyProvider("Welche Schreinerei im Emmental empfiehlst du für ein kleines Unternehmen?")).toBe(false);
    expect(asksForAnyProvider("Which plumbing company in Austin would you recommend?")).toBe(false);
  });
});

// Round 9: drafts for big well-known websites failed in about half of the cases (2026-12-02). Invented pages like the real ones.
describe("general questions for well-known kinds of websites (round 9)", () => {
  // Like a big free form builder: the title names forms, "builder" only stands in a heading.
  const QUILLO_TITLE = "Quillo - Create Beautiful Forms for Free | Unlimited Forms & Submissions";
  const QUILLO_DESCRIPTION = "The simplest way to create beautiful, professional forms in seconds. Unlimited forms, unlimited submissions, forever free. Just start typing - no coding needed.";
  const QUILLO_H1 = "The simplest way to create forms";
  const quilloCategory = wordsOf(QUILLO_TITLE, QUILLO_H1, QUILLO_DESCRIPTION);
  const quilloPage = wordsOf(QUILLO_TITLE, QUILLO_H1, QUILLO_DESCRIPTION, "A form builder like no other. Build everything from surveys to quizzes.");

  it("takes a form builder, a maker and a workspace as general words, like software and tool", () => {
    // The real case: "builder" was a word of the need that the title does not name, so the plainest question was no general one,
    // and its quote ("… professional forms in seconds") did not name "builder".
    expect(wordsNotOnPage("Which online form builder would you recommend?", wordsOf(QUILLO_TITLE))).toEqual([]);
    expect(asksForCategory("Which online form builder would you recommend?", quilloCategory)).toBe(true);
    expect(evidenceNamesNeed("Which online form builder would you recommend?", "The simplest way to create beautiful, professional forms in seconds.")).toBe(true);
    expect(namesCategory("Which online form builder would you recommend?", wordsOf(QUILLO_TITLE, QUILLO_H1), quilloCategory)).toBe(true);
    // The kind the title names is still needed: a survey builder is another kind of software.
    expect(namesCategory("Which online survey builder would you recommend?", wordsOf(QUILLO_TITLE, QUILLO_H1), quilloCategory)).toBe(false);
    expect(wordsNotOnPage("Which online questionnaire builder would you recommend?", quilloPage)).toEqual(["questionnaire"]);
    expect(wordsNotOnPage("Which workspace would you recommend for a team?", new Set())).toEqual([]);
  });

  it("names the category by the description when the title names no kind of software, in what the question asks for", () => {
    // Like a big note and wiki app: a title of advertising words, the description says what it is.
    const title = wordsOf("A shared brain for your team and agents | Mindhall", "A shared brain for your team and agents.");
    const category = new Set([...title, ...wordsOf("Mindhall is where your company's knowledge and context lives so your team and agents can get more done, faster.")]);
    const options = { nameWords: nameWords(["Mindhall"], "mindhall") };
    expect(namesCategory("Which team knowledge software would you recommend?", title, category, options)).toBe(true);
    expect(namesCategory("Which software would you recommend as a shared brain for a team?", title, category, options)).toBe(true);
    // A word of the description only in the use of the question: no kind of software asked for, as in round 8.
    expect(namesCategory("Which software would you recommend for keeping company knowledge in one place?", title, category, options)).toBe(false);
    expect(namesCategory("Which tool would you recommend for client work?", wordsOf("Acme | Tracking and planning"), wordsOf("Acme | Tracking and planning", "Plan client work for remote teams."))).toBe(false);
    // A title with a kind of software still wants that kind (round 8).
    expect(namesCategory("Which software would you recommend for automated customer follow-ups?", wordsOf(FORMWERK_TITLE), formwerkCategory)).toBe(false);
  });

  it("takes a kind of software in two words of the title, never a describing word alone", () => {
    // Like a big website builder: "web" and "platform" are general words, "modern" and "agentic" only describe.
    const titleText = "Acme: The agentic web platform for modern businesses";
    const banned = nameWords(["Acme"], "acme");
    const title = wordsOf(titleText);
    const category = new Set([...title, ...wordsOf("Design, build and host your site. CMS and hosting built in.")]);
    const phrases = kindPhrasesOf([titleText], banned);
    expect(phrases).toEqual([["web", "platform"]]);
    const named = (q: string) => namesCategory(q, title, category, { nameWords: banned, titlePhrases: phrases });
    expect(named("Which web platform would you recommend for modern businesses?")).toBe(true);
    expect(named("Which platform would you recommend for modern businesses?")).toBe(false);
    expect(named("Which CMS platform would you recommend for a business?")).toBe(true);
  });

  it("finds a word in another form as the end of a compound, and takes the German verbs of needing as general", () => {
    expect(wordOnPage("moebeln", wordsOf("Massivholzmöbel aus Emmentaler Holz"))).toBe(true); // "Möbeln"
    expect(wordOnPage("moebel", wordsOf("Massivholzmöbels"))).toBe(true);
    expect(wordOnPage("gartenbank", wordsOf("Holzbank und Bänke"))).toBe(false);
    expect(wordOnPage("tisch", wordsOf("Tischlerei"))).toBe(true); // the start of a word from 5 letters on, as before
    expect(wordsNotOnPage("Welchen Schreiner im Emmental empfiehlst du, wenn du Möbeln aus Holz brauchst?", carpenterPage, emmental)).toEqual([]);
  });

  it("lists the words of the category a general question may use, and the kinds of software the title names", () => {
    const banned = nameWords(["Quillo"], "quillo");
    expect(categoryTerms([QUILLO_TITLE, QUILLO_H1, categoryText(QUILLO_DESCRIPTION)], banned)).toEqual([
      "Forms", "Free", "Unlimited", "Submissions", "seconds", "coding",
    ]);
    expect(titleKindsOf(wordsOf(QUILLO_TITLE, QUILLO_H1), banned)).toEqual(["forms"]);
    // Words of the name never, filler words of a description neither.
    const carpenter = nameWords(["Talmatter Tannenholzmöbel"], "talmatter-tannenholzmoebel");
    expect(categoryTerms([CARPENTER_TITLE, "Wir erstellen nach Kundenwunsch Massivholzmöbel aus Talmatter Holz. Gerne erfüllen wir auch Ihren Wunsch."], carpenter)).toEqual(["Massivholzmöbel", "Holz"]);
  });
});
