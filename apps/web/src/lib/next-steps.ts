// Next steps, derived from the measured data by fixed rules (no further AI call). A step is given only when the data of this
// check gives a reason for it, and that reason is in its text. Each step speaks to the owner first, in everyday words and short
// sentences (about 60 words); technical names go into `developer`, which the page shows small as "For your web developer: …".
// Every line of a step says what to do, or it is left out, and no step says what another one says. Rules:
//   - the questions where the company was named in a quarter of the answers or less (up to 3), as a list, each with its count
//     ("named in 0 of 4") and what to do: a page to add (its topic taken from the question), or the homepage for the broadest
//     question (general, without "for …": "Welchen Schreiner im Emmental empfiehlst du?") and for a topic that is what the whole
//     website is about (in the company name, the homepage title or the web address); never "add a page that answers" the broadest
//     question; and the companies the AIs recommended most for it (the same as on the card of the question, at most five, else
//     "No company stood out"); "if you offer this", never "also offer this"; "never" only for 0,
//   - a local business whose homepage does not say where it is (site.contact): one step on top, saying what the homepage already
//     names ("mentions "Emmentaler Holz", but not where you are") and exactly what is missing; it takes the broadest weak question,
//     which the question step then leaves out, so nothing is said twice,
//   - a website builder's default title: a short step of its own, with an example in the words of the website ("… im Emmental",
//     as the questions write the place) and where the owner changes it,
//   - a strong result: where the company was not named first, who came before it there, and the pages of theirs the AIs used,
//   - when the answers that named the company used one page of its website (not the homepage) in 2 answers or more and mostly
//     named it there, that page as the model instead: "Make more pages like your page "Beds"",
//   - a strong result (often named) gets no "add a page with your prices" and no directory: instead who keeps up with it,
//     which AI leaves it out (only when the ranges do not overlap) and where its own website was not used,
//   - a directory or review site (directories.ts): "check your profile" with a link to each one named, nothing said about what an
//     entry costs, the AI that used them most when it never named the company, or "ask for reviews there" when a page of it
//     the AIs used shows the brand. For a local business it comes before the comparison with a competitor when that site was
//     used in 2 answers or more,
//   - a competitor named more often: the one whose page the AIs used is about a topic where the company was weak (its page
//     "Massivholzmöbel" for "Möbel aus Holz"), else the one named most; a link to its website and, when it is another address,
//     to that page; when none was named more often, where the one named most keeps up, with its page used for that question,
//   - robots only when the check read robots.txt and it blocks AI search robots (site.blockedBots), then with their names;
//     never a general robots tip,
//   - one to four steps, never two of the same kind; "measure again" only when nothing else is left,
//   - a business that sells online or everywhere hears about its product, never "how to reach you" or "the towns you work in".
import { type Engine, intervalsOverlap, type Rate } from "@seenstat/core";
import { readableHost } from "./address";
import { companyList, companyName, joinList, MAX_NAMES_IN_LINE, namesInLine } from "./format";

/** A link under a step: "Its website: brunnhalder-schreinerei.ch". */
export interface StepLink {
  lead: string;
  label: string;
  url: string;
}

export interface NextStep {
  id: string;
  title: string;
  /** What this check found that worked, as its own paragraph before the detail (the own page that worked). */
  proof?: string;
  detail: string;
  /** A list under the detail: the questions of the question step, each with a short tip. */
  items?: StepItem[];
  /** A short text after the list. */
  more?: string;
  /** Shown once before the links when they are all of one kind ("Websites"); the leads of the links are then left out. */
  linksLead?: string;
  /** The same advice with the technical names, for whoever looks after the website. */
  developer?: string;
  links?: StepLink[];
}

/** One question in a step: the question as asked (quoted, with its count when it was named) and what to do about it. */
export interface StepItem {
  question: string;
  tip: string;
  /** Pages the tip is about (pages of another company the AIs used). */
  links?: StepLink[];
}

/** A company named before the own company in the answers to one question, with pages of its website those answers used. */
export interface AheadCompany {
  key: string;
  /** Answers to the question that named it before the own company. */
  count: number;
  pages: { url: string; label: string; count: number }[];
}

export interface StepQuestion {
  question: string;
  /** The words of the homepage this question was drafted from, when known. */
  evidence?: string | null;
  /** Usable answers that named the company, and all usable answers. */
  named: number;
  counted: number;
  kind?: "general" | "specialty" | null;
  /** Companies the AIs recommended in the answers to this question, most often first. */
  recommended?: string[];
  /** The companies recommended most for this question, as the card of the question shows them (ties up to 3, then how many more). */
  top?: { keys: string[]; others: number; count: number; counted: number } | null;
  /** Usable answers to this question that used the own website. */
  used?: number;
  /** Pages of the own website (not the homepage) used by the answers that named the company, with the AIs that used each. */
  namedPages?: { name: string; url: string; by: string[] }[];
  /** Answers that named the company with a known place, and how many of them named it first. */
  places?: { known: number; first: number };
  /** Companies named before the company in those answers, most often first. */
  ahead?: AheadCompany[];
}

/** A page of the own website (not the homepage) that the answers naming the company used: proof of what works. */
export interface WorkedPage {
  /** The page as people know it: its title without the name of the website, or its address. */
  name: string;
  url: string;
  /** Usable answers that listed the page, how many of them named the company, and how many of those named it first. */
  used: number;
  named: number;
  first: number;
  /** The question (index in `questions`) where the page was in the most answers that named the company. */
  question: number;
  /** In how many questions the page was used. */
  questions: number;
}

export interface StepCompetitor {
  /** Name (method "names") or web address (method "domains"). */
  key: string;
  count: number;
  /** Its own website, when known. */
  domain?: string | null;
  /** The page of its website the AIs used most, and in how many answers. */
  topPage?: { url: string; label: string; count: number } | null;
  /**
   * Every page of its website the AIs used, most used first: its name without the company name ("Massivholzmöbel"), in how
   * many answers, and per question (in the order of `questions`) in how many answers to it.
   */
  pages?: CompetitorPage[];
  /** Per question, in the order of `questions`: usable answers that named it. */
  perQuestion?: number[];
}

/** A page of a competitor's website the AIs used. */
export interface CompetitorPage {
  url: string;
  label: string;
  count: number;
  /** Per question, in the order of `questions`: answers to it that used the page. */
  perQuestion?: number[];
  /** True for the homepage of the website (then the step links the website once, not twice). */
  home?: boolean;
}

/** A directory or review site the AIs used (directories.ts), and whether a page of it they used shows the brand. */
export interface StepListing {
  site: string;
  label: string;
  count: number;
  brandListed: boolean;
  /** The answers that used it: an id of the answer and its AI, so a step can say which AI used these sites most. */
  uses?: { answer: string; engine: Engine }[];
}

export interface StepInput {
  domain: string;
  /** The language of the questions and the website ("de"), for the example title. */
  language?: string;
  /** The company name, for the example title. */
  brand?: string;
  /** Every question with its usable answers and how many of them named the company, in the order they were asked. */
  questions: StepQuestion[];
  overall: { mentioned: Rate; cited: Rate };
  /** True when the verdict on top is "Often named" (from the general questions when their kinds are known). */
  strong?: boolean;
  /** Per AI; `cited` (answers that used the own website) decides whether a robot tip makes sense. */
  engines: { engine: Engine; label: string; mentioned: Rate; cited?: Rate }[];
  /** Competitors by name or web address, most named first. */
  competitors: StepCompetitor[];
  /** Directories and review sites the AIs used, most used first. */
  listings?: StepListing[];
  /** Of the usable answers that named the company: how many had used its website. */
  namedAndUsed?: { named: number; used: number } | null;
  /** Town or region of a local business, null or absent for a business that sells online or everywhere. */
  city?: string | null;
  /**
   * What the homepage showed, when the check could read it; `blockedBots` the AI search robots its robots.txt blocks; `contact`
   * whether it shows a street address, a phone number and the town or region (absent: not known).
   */
  site?: {
    title: string | null;
    defaultTitle: boolean;
    blockedBots?: string[];
    contact?: { address: boolean; phone: boolean; place: boolean };
  } | null;
  /** The own web address as some answers wrote it wrongly. */
  misspelledDomains?: { written: string; count: number }[];
  /** A page of the own website that worked (see WorkedPage), when there is one. */
  workedPage?: WorkedPage | null;
}

/** A step plus the kind of advice it gives: two steps of the same kind would say the same thing twice. */
type Candidate = NextStep & { advice: string };

/**
 * Robots of each AI that matter for its answers with web search (as robots.txt names them, lower case). Robots that only
 * collect training data (GPTBot, ClaudeBot, Google-Extended) do not decide whether an AI can read a website to answer.
 */
const SEARCH_ROBOTS: Record<Engine, readonly string[]> = {
  chatgpt: ["oai-searchbot", "chatgpt-user"],
  claude: ["claude-searchbot", "claude-user"],
  gemini: ["googlebot"],
  perplexity: ["perplexitybot", "perplexity-user"],
};

const ENGINE_LABELS: Record<Engine, string> = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini", perplexity: "Perplexity" };

/** The robots robots.txt blocks, as the check read them; empty when none or unknown. */
const blockedBots = (input: StepInput): string[] => input.site?.blockedBots ?? [];

/** The AIs whose search robots are among the blocked ones, in the usual order. */
function blockedEngines(bots: readonly string[]): Engine[] {
  const lower = new Set(bots.map((b) => b.toLowerCase()));
  return (Object.keys(SEARCH_ROBOTS) as Engine[]).filter((e) => SEARCH_ROBOTS[e].some((r) => lower.has(r)));
}

/** The blocked robots of one AI, as robots.txt writes them. */
const botsOf = (bots: readonly string[], engine: Engine) => bots.filter((b) => SEARCH_ROBOTS[engine].includes(b.toLowerCase()));

const times = (n: number) => (n === 1 ? "1 answer" : `${n} answers`);
const quoted = (q: StepQuestion) => `"${q.question.trim()}"`;

/** "for", "für" and their siblings: what a question asks for comes after it. */
const FOR_WORD = /\s(?:für|fuer|for|pour|per|para)\s+/iu;
/** Verbs that close a question after its topic ("… für ein Balkenbett empfehlen?"). */
const CLOSING_VERB = /\s+(?:empfehlen|empfohlen|beauftragen|wählen|waehlen|nehmen|anfragen|kontaktieren|nennen|recommend|consigliare|consiglieresti|recommander|recomendar|recomendarías)$/iu;
/** An article at the start of a topic ("ein Balkenbett", "a small business"). */
const LEADING_ARTICLE = /^(?:der|die|das|den|dem|des|ein|eine|einen|einem|einer|eines|a|an|the|le|la|les|l'|un|une|des|du|il|lo|i|gli|uno|una|el|los|las)\s+/iu;
/** A word that shows the topic is a sentence, not a thing: "für Treppen empfiehlst du im Emmental". */
const PRONOUN = /(?:^|\s)(?:du|dich|dir|you|sie|ihr|tu|vous|te|ti)(?:\s|$)/iu;

/**
 * What a question asks for, in its own words, when it says so after "for" or "für": "massgefertigte Möbel" of "Welchen
 * Schreiner im Emmental würdest du für massgefertigte Möbel empfehlen?". Null when the question does not say it that way.
 */
export function topicOf(question: string, limits: { words: number; length: number } = { words: 6, length: 60 }): string | null {
  const text = question.replace(/\s+/g, " ").trim();
  const match = FOR_WORD.exec(text);
  if (!match) return null;
  let topic = text.slice(match.index + match[0].length).replace(/[?!.\s]+$/u, "").trim();
  topic = topic.replace(CLOSING_VERB, "").replace(LEADING_ARTICLE, "").trim();
  const words = topic.split(" ").filter((w) => w !== "");
  if (words.length === 0 || words.length > limits.words || topic.length > limits.length || PRONOUN.test(topic)) return null;
  return topic;
}

/** The name of a specialty as its question asks for it, a little longer than a topic may be: "automated customer follow-ups". */
export const specialtyName = (question: string): string | null => topicOf(question, { words: 10, length: 80 });

/** Words that ask for a recommendation. */
const RECOMMEND = /recommend|empfiehl|empfehl|recommand|conseill|consigli|recomiend|recomend/iu;

/**
 * The broadest question: a general question that asks only for the kind of business (and the place), without "for …", and
 * asks for a recommendation: "Welchen Schreiner im Emmental empfiehlst du?". Most customers ask it first. The homepage answers
 * it, never a page of its own (round 8).
 */
export function isBroadest(q: Pick<StepQuestion, "question" | "kind">): boolean {
  return q.kind === "general" && topicOf(q.question) === null && RECOMMEND.test(q.question);
}

const isLocal = (input: StepInput) => typeof input.city === "string" && input.city.trim() !== "";

const isStrong = (input: StepInput) =>
  input.strong ?? (input.overall.mentioned.total > 0 && input.overall.mentioned.share >= 0.5);

/** What to look at on a website, in the words that fit the business. */
function whatToShow(input: StepInput): string {
  return isLocal(input)
    ? "what it offers, for whom, price examples, photos of its work and the places it serves"
    : "what it offers, for whom, prices, its features and how it compares with others";
}

/** Named in a quarter of the usable answers or less (at most 1 of 4). */
const isWeak = (q: StepQuestion) => q.counted > 0 && q.question.trim() !== "" && q.named * 4 <= q.counted;

/** The questions where the company was named in a quarter of the answers or less, in the order asked, at most three. */
export function weakQuestions(input: StepInput): StepQuestion[] {
  return input.questions.filter(isWeak).slice(0, 3);
}

/**
 * "Recommended most often: A and B, in 3 of 4 answers each" from the card of the question, or the first two recommended. More
 * than five tied companies are no "most often": "No company stood out: 7 were recommended in 2 of 4 answers each." (round 8)
 */
function recommendedText(q: StepQuestion, strong: boolean): string | null {
  const top = q.top;
  if (top && top.keys.length > 0) {
    const n = top.keys.length + top.others;
    if (n > MAX_NAMES_IN_LINE) return `No company stood out: ${n} were recommended in ${top.count} of ${top.counted} answers each.`;
    const names = namesInLine(top.keys, top.others);
    const each = n > 1 ? " each" : "";
    return strong
      ? `The AIs recommended ${names} instead, in ${top.count} of ${top.counted} answers${each}.`
      : `The AIs recommended ${names} most often, in ${top.count} of ${top.counted} answers${each}.`;
  }
  const others = (q.recommended ?? []).slice(0, 2);
  if (others.length === 0) return null;
  return strong ? `The AIs recommended ${companyList(others)} instead.` : `The AIs recommended ${companyList(others)}.`;
}

/** Letters only, lower case, without accents, so "Möbel" is found in "massivholzmoebel" and "Massivholzmöbel". */
function folded(text: string): string[] {
  const lower = text.toLowerCase();
  const plain = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const spelled = lower.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  return [...new Set([plain(lower), plain(spelled)])];
}

/** Small words that say nothing about the topic. */
const FILLER = new Set(
  "nach with from ohne über ueber your their eine einen einem einer eines dein deine mein meine sowie oder near pour avec dans sans della degli delle para".split(" "),
);

/**
 * The topic of a question is what the whole website is about when every word of it (4 letters or more, small words left out)
 * stands in the company name, the homepage title or the web address: "Möbel" for "Talmatter Tannenholzmöbel". Then a page of
 * its own makes no sense: the homepage should say it.
 */
export function isMainTopic(topic: string, input: Pick<StepInput, "brand" | "domain" | "site">): boolean {
  const words = topic
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => [...w].length >= 4 && !FILLER.has(w.toLowerCase()));
  if (words.length === 0) return false;
  const label = input.domain.toLowerCase().replace(/^www\./, "").split(".")[0] ?? "";
  const places = [input.brand ?? "", input.site?.title ?? "", label].filter((t) => t.trim() !== "").flatMap(folded);
  return words.every((word) => folded(word).some((w) => places.some((place) => place.includes(w))));
}

/**
 * A question whose topic is what the whole website is about: the homepage, not a new page, answers it. A question without a
 * topic in its words ("Which alternatives are there to the best known names?") is never taken for one.
 */
function homepageAnswers(q: StepQuestion, input: StepInput): boolean {
  const topic = topicOf(q.question);
  return topic !== null && isMainTopic(topic, input);
}

/** What a weak question needs: the homepage (the broadest question, or the topic of the whole website) or a page of its own. */
type Fix = "broad" | "home" | "page";

function fixOf(q: StepQuestion, input: StepInput): Fix {
  if (isBroadest(q)) return "broad";
  return homepageAnswers(q, input) ? "home" : "page";
}

/** What the homepage should say, in the words that fit the business. */
const homepageSays = (local: boolean) =>
  local ? "who you are, what you do and where" : "what your product is, for whom and what it costs";

/** Why the homepage, not a page of its own, answers a question. */
const homeReason = (fix: Fix) => (fix === "broad" ? "Most customers ask this first" : "Your whole website is about this");

/** The question as the list shows it: quoted, with its count when it was named, and when no AI used the own website for it. */
function questionLabel(q: StepQuestion): string {
  // The count also for 0 (round 8): the line says "named in 0 of 4", not only that no AI used the website
  const parts = [`named in ${q.named} of ${q.counted}`];
  if (q.used === 0) parts.push("no AI used your website for it");
  return `${quoted(q)}${parts.length > 0 ? ` (${parts.join(", ")})` : ""}`;
}

/**
 * One line of the question step: the question, then what to do and whom the AIs recommended. A page of its own only for a topic
 * that needs one; the broadest question and the topic of the whole website go to the homepage. `home` says how much of the
 * homepage advice this line carries: all of it ("full", the first such line), a short "too" ("again"), or only the reason when
 * the text of the step says what to do ("none").
 */
function questionItem(q: StepQuestion, strong: boolean, local: boolean, fix: Fix, home: "full" | "again" | "none"): StepItem {
  const question = questionLabel(q);
  const others = recommendedText(q, strong);
  if (strong) {
    // The text of the step says what to do; the line says whom (round 8: no sentence twice in one step)
    return { question, tip: others ?? "Read the answers below to see whom the AIs recommended instead." };
  }
  let action: string;
  if (fix === "page") {
    const topic = topicOf(q.question);
    action = topic ? `Add a page about "${topic}"${local ? "" : " that says what your product does for it"}.` : "Add a page that answers this question.";
  } else if (home === "full") {
    action = `${homeReason(fix)}: say plainly on your homepage ${homepageSays(local)}.`;
  } else if (home === "again") {
    action = `${homeReason(fix)}: your homepage should answer it too.`;
  } else {
    action = `${homeReason(fix)}.`;
  }
  return { question, tip: others ? `${action} ${others}` : action };
}

/**
 * What the check found for the weak questions, in numbers: "never" only for 0 of the answers, else "in only 1 of 4 answers".
 * `listed` are the questions in the list, `all` every weak question, `asked` the questions with usable answers.
 */
function foundText(listed: readonly StepQuestion[], all: readonly StepQuestion[], asked: number): string {
  if (listed.length === 1) {
    const q = listed[0]!;
    return q.named === 0
      ? `No AI named you for this question (0 of ${q.counted} answers).`
      : `AIs named you in only ${q.named} of ${q.counted} answers for this question.`;
  }
  const questions = (n: number) => (n === 1 ? "1 question" : `${n} questions`);
  const of = (n: number) => (n === asked ? `all ${asked} questions` : `${n} of the ${asked} questions`);
  const example = all.length > listed.length ? ", for example" : "";
  const never = all.filter((q) => q.named === 0);
  const some = all.filter((q) => q.named > 0);
  const first = some[0];
  const uniform = first !== undefined && some.every((q) => q.named === first.named && q.counted === first.counted);
  const only = first
    ? uniform
      ? `in only ${first.named} of ${first.counted} answers${some.length > 1 ? " each" : ""}`
      : "in a quarter of the answers or fewer"
    : "";
  if (some.length === 0) return `No AI named you for ${of(never.length)}${example}.`;
  if (never.length === 0) return `For ${of(some.length)}${example}, you were named ${only}.`;
  return `No AI named you for ${of(never.length)}. For ${some.length === 1 ? "1 more" : `${some.length} more`}, you were named ${only}.`;
}

/**
 * The same for the weak questions that are left when the homepage step on top took the others (round 8): only what is true of
 * the listed ones, never "1 of the 4 questions" when a question said elsewhere was not named either.
 */
function foundPartText(listed: readonly StepQuestion[]): string {
  if (listed.length === 1) return foundText(listed, listed, 0);
  if (listed.every((q) => q.named === 0)) return "No AI named you for these questions.";
  const first = listed[0]!;
  const uniform = listed.every((q) => q.named === first.named && q.counted === first.counted);
  return uniform
    ? `For these questions, you were named in only ${first.named} of ${first.counted} answers each.`
    : "For these questions, you were named in a quarter of the answers or fewer.";
}

/** "the AIs used it in 2 answers, and both named you first" */
function workedText(page: WorkedPage): string {
  const all = page.named === page.used;
  const first = page.first === page.named;
  if (all) {
    const who = page.used === 2 ? "both" : `all ${page.used}`;
    return `the AIs used it in ${page.used} answers, and ${who} named you${first ? " first" : ""}`;
  }
  return `of the ${page.used} answers that used it, ${page.named} named you${first ? " first" : ""}`;
}

/**
 * For the questions where the AIs did find the company: the page of its own website those answers used, as the model for the
 * new pages, with a link. Prefers a page whose address or name has a word of the question's topic. Null without such a page:
 * a line without something to do is left out.
 */
function goodLine(input: StepInput, good: readonly StepQuestion[], all: number): { text: string; link: StepLink } | null {
  for (const q of good) {
    const pages = q.namedPages ?? [];
    if (pages.length === 0) continue;
    const topic = topicOf(q.question);
    const words = topic ? topic.split(/[^\p{L}\p{N}]+/u).filter((w) => [...w].length >= 4).flatMap(folded) : [];
    // "Himmelbett" and "/produkte/betten/" share the stem "bett": a word of the page, without a plural ending, in the topic
    const stem = (word: string) => (word.length > 5 ? word.replace(/(?:en|er|e|n|s)$/, "") : word);
    const matches = (page: { name: string; url: string }) =>
      folded(`${page.name} ${page.url}`)
        .flatMap((text) => text.split(/[^\p{L}\p{N}]+/u))
        .filter((token) => token.length >= 4)
        .some((token) => words.some((w) => w.includes(stem(token)) || token.includes(stem(w))));
    const page = pages.find(matches) ?? pages[0]!;
    const which = good.length === 1 && q.named === all ? "only" : "most often";
    const who = joinList(page.by);
    return {
      text: `AIs named you ${which} for the question ${quoted(q)} (${q.named} of ${q.counted}). ${who} used your page "${page.name}" there: make the new pages like it.`,
      link: { lead: "Your page", label: page.name, url: page.url },
    };
  }
  return null;
}

function questionStep(input: StepInput, strong: boolean, contactShown = false): Candidate | null {
  const local = isLocal(input);
  const everyWeak = input.questions.filter(isWeak);
  // With the homepage step on top, the questions the homepage answers are said there, not a second time here (round 8)
  const allWeak = strong || !contactShown ? everyWeak : everyWeak.filter((q) => fixOf(q, input) === "page");
  const weak = allWeak.slice(0, 3);
  if (weak.length === 0) return null;
  const one = weak.length === 1;
  const none = allWeak.every((q) => q.named === 0);
  const asked = input.questions.filter((q) => q.counted > 0).length;
  const found = allWeak.length < everyWeak.length ? foundPartText(weak) : foundText(weak, allWeak, asked);
  const fixes: Fix[] = weak.map((q) => (strong ? "page" : fixOf(q, input)));
  // The questions a new page answers; the others are answered by the homepage
  const forPages = weak.filter((_, i) => fixes[i] === "page");
  const homeOnly = !strong && forPages.length === 0;
  let homeSaid = false;
  const items = weak.map((q, i) => {
    const fix = fixes[i]!;
    let home: "full" | "again" | "none" = "none";
    if (fix !== "page" && !homeOnly) {
      home = homeSaid ? "again" : "full";
      homeSaid = true;
    }
    return questionItem(q, strong, local, fix, home);
  });
  const worked = strong || forPages.length === 0 ? null : workedPageOf(input, weak);
  if (worked) {
    const q = input.questions[worked.question]!;
    const where =
      worked.questions > 1
        ? ` For example for the question ${quoted(q)} (named in ${q.named} of ${q.counted}).`
        : ` That was for the question ${quoted(q)} (named in ${q.named} of ${q.counted}).`;
    const what = local
      ? "with photos of your work, a price example and the towns you work in"
      : "with what your product does for it, its price and who it is for";
    const like =
      forPages.length < weak.length
        ? `For each topic below that needs a page and that you offer, make a page like that one, ${what}.`
        : `If you offer ${one ? "this" : "these things"}, ${one ? "give it a page like that one" : "give each one a page like that one"}, ${what}.`;
    return {
      id: "question",
      advice: "page",
      title: `Make more pages like your page "${worked.name}"`,
      proof: `Your page "${worked.name}" works: ${workedText(worked)}.${where}`,
      detail: `${found} ${like}`,
      items,
      links: [{ lead: "Your page", label: worked.name, url: worked.url }],
    };
  }
  // Where the AIs did find the company: the questions with half or more of the answers, when there are one or two
  const good = input.questions.filter((q) => q.counted > 0 && q.named > 0 && q.named * 2 >= q.counted);
  const namedAll = input.questions.reduce((n, q) => n + q.named, 0);
  const goodPage = !strong && good.length > 0 && good.length <= 2 && forPages.length > 0 ? goodLine(input, good, namedAll) : null;
  let advice: string;
  if (strong) {
    advice = "Look at what the websites of the companies below show on this that yours does not.";
  } else if (homeOnly) {
    // One action for the whole step; the lines below only say why
    advice = `Say plainly on your homepage ${homepageSays(local)}.`;
  } else if (forPages.length < weak.length) {
    // Pages and the homepage side by side: no sentence that a page is better in general, which a line below would contradict
    advice = local
      ? "Below, for each question, what to do. Give a new page photos of your work, a price example and the towns you work in."
      : "Below, for each question, what to do. A new page should say what your product does, its price and who it is for.";
  } else if (local) {
    advice = `If you offer ${one ? "this" : "these things"}, give ${one ? "it" : "each one"} a page of its own on ${input.domain}, with photos of your work, a price example and the towns you work in. A page of its own is easier for the AIs to find than a line on your homepage.`;
  } else {
    advice = `If you offer ${one ? "this" : "these things"}, give ${one ? "it" : "each one"} a page on ${input.domain}: what your product does, its price, who it is for and how it compares with the alternatives.`;
  }
  const where = none ? "no AI named you" : "you were named least";
  const title = strong
    ? `Look at ${one ? "the question" : "the questions"} where ${where}`
    : homeOnly
      ? "Say plainly on your homepage what you do"
      : one
        ? "Show this topic on your website"
        : "Show these topics on your website";
  return {
    id: "question",
    advice: "page",
    title,
    detail: `${found} ${advice}`,
    items,
    ...(goodPage ? { more: goodPage.text, links: [goodPage.link] } : {}),
  };
}

/** The worked page, when there is one and its question is not among the listed weak ones (it would be quoted twice). */
function workedPageOf(input: StepInput, weak: readonly StepQuestion[]): WorkedPage | null {
  const page = input.workedPage;
  if (!page || page.named < 2 || page.named * 2 <= page.used || page.name.trim() === "") return null;
  const q = input.questions[page.question];
  if (!q || weak.includes(q)) return null;
  return page;
}

/** Words before a place in a question: "im Emmental", "in der Ostschweiz", "near Austin", "à Lausanne". Longer ones first. */
const PLACE_WORDS = ["in der", "in den", "in the", "an der", "im", "in", "am", "bei", "near", "around", "à", "au", "aux", "en", "nel", "nella", "a"];

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The place as the website's language says it, for the example title: the words before it in a question that names it ("im
 * Emmental" of "Welchen Schreiner im Emmental empfiehlst du?"), else the usual word of the language ("in Bern", "à Genève").
 * Never "in Emmental" on a German website when the questions say "im Emmental".
 */
export function placePhrase(city: string, questions: readonly string[], language?: string | null): string {
  const place = city.trim();
  const pattern = new RegExp(`(?:^|\\s)(${PLACE_WORDS.map(escapeRegExp).join("|")})\\s+${escapeRegExp(place)}(?=$|[\\s?!.,;:])`, "iu");
  for (const question of questions) {
    const match = pattern.exec(question.replace(/\s+/g, " "));
    if (match) return `${match[1]!.toLowerCase()} ${place}`;
  }
  const lang = (language ?? "").toLowerCase().slice(0, 2);
  return `${lang === "fr" ? "à" : lang === "it" ? "a" : "in"} ${place}`;
}

/**
 * Where the homepage already names the place, though not as where the business is: "Emmentaler Holz" in "Massivholzmöbel aus
 * Emmentaler Holz" for the Emmental. Taken from the words of the homepage the questions were drafted from: the word with the
 * place in it, and the noun after it when the word is made from the place ("Emmentaler Holz", not "Emmental und"). Null when
 * none of them names it.
 */
export function placeMention(city: string, quotes: readonly (string | null | undefined)[]): string | null {
  const stems = folded(city.trim()).filter((stem) => stem.length >= 4);
  if (stems.length === 0) return null;
  const clean = (word: string | undefined) => (word ?? "").replace(/[^\p{L}\p{N}-]/gu, "");
  for (const quote of quotes) {
    const words = (quote ?? "").split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      const word = clean(words[i]);
      const forms = folded(word);
      if (!forms.some((form) => stems.some((stem) => form.includes(stem)))) continue;
      const exact = forms.some((form) => stems.includes(form));
      const next = clean(words[i + 1]);
      return !exact && next !== "" && /^\p{Lu}/u.test(next) ? `${word} ${next}` : word;
    }
  }
  return null;
}

/** The advice about a builder's default title, or null when the title is not one. Says where to change it, for the owner too. */
function titleAdvice(input: StepInput): string | null {
  const title = input.site?.title?.trim();
  if (!input.site?.defaultTitle || !title) return null;
  const brand = input.brand?.trim() || input.domain;
  const city = input.city?.trim();
  const where = city ? ` ${placePhrase(city, input.questions.map((q) => q.question), input.language)}` : "";
  const example = `${brand} | [what you offer]${where}`;
  const give = city ? "your company name, what you offer and where" : "your company name and what you offer";
  return `Your homepage title is "${title}", the standard text of your website builder. Google and the AIs read it. Change it to ${give}, for example: "${example}". Replace the words in brackets. In most website builders you find the title under page settings or SEO settings.`;
}

const TITLE_DEVELOPER = "Set the title tag of the homepage.";

/** A builder's default title: always a short step of its own (round 8), with the place in the words of the website. */
function titleStep(input: StepInput): Candidate | null {
  const detail = titleAdvice(input);
  if (!detail) return null;
  return { id: "title", advice: "title", title: "Give your homepage a real title", detail, developer: TITLE_DEVELOPER };
}

/**
 * A local business whose homepage does not say where it is: what it already says ("mentions "Emmentaler Holz""), what exactly is
 * missing (street address, phone number, town or region), and, when `quote` is set, the broadest weak question (or the weak
 * question about the whole website), which this step answers instead of a line in the question step. On top.
 */
function contactStep(input: StepInput, quote: boolean): Candidate | null {
  const contact = input.site?.contact;
  if (!isLocal(input) || !contact) return null;
  if (contact.address && contact.phone && contact.place) return null;
  const city = input.city!.trim();
  const mention = contact.place ? null : placeMention(city, input.questions.map((q) => q.evidence));
  const missing = [
    ...(contact.address ? [] : ["no street address"]),
    ...(contact.phone ? [] : ["no phone number"]),
    ...(contact.place ? [] : [mention ? "no town" : "no town or region"]),
  ];
  const where = !contact.place || !contact.address;
  const opening = mention
    ? `Your homepage mentions "${mention}", but not where you are: it has ${joinList(missing)}.`
    : where
      ? `Your homepage does not say where you are: it has ${joinList(missing)}.`
      : `Your homepage has ${joinList(missing)}.`;
  const add = [...(contact.address ? [] : ["your address"]), ...(contact.phone ? [] : ["your phone number"]), `the places you serve (such as ${city})`];
  const weak = quote ? input.questions.filter(isWeak) : [];
  const asked = weak.find((q) => isBroadest(q)) ?? weak.find((q) => fixOf(q, input) === "home");
  const count = (q: StepQuestion) => (q.named === 0 ? `no AI named you (0 of ${q.counted} answers)` : `you were named in only ${q.named} of ${q.counted} answers`);
  const why = asked
    ? ` For ${quoted(asked)}, ${isBroadest(asked) ? "the question most customers ask first" : "what your whole website is about"}, ${count(asked)}.`
    : "";
  return {
    id: "contact",
    advice: "contact",
    title: "Say on your homepage where you are",
    detail: `${opening} Add ${joinList(add)}, as text.${why}`,
    developer: "Put the address and phone number in the text of the homepage, not only in an image, and add LocalBusiness structured data (schema.org) with address and telephone.",
  };
}

function misspelledStep(input: StepInput): Candidate | null {
  const first = (input.misspelledDomains ?? []).find((m) => m.count > 0 && m.written.toLowerCase() !== input.domain.toLowerCase());
  if (!first) return null;
  return {
    id: "misspelled",
    advice: "address",
    title: "Make sure your web address is written right",
    detail: `${times(first.count)} wrote your address as ${first.written} instead of ${input.domain}. Customers who type that do not reach you. Write your address the same way everywhere: on your website, in directories and on your social profiles.`,
    developer: `If ${first.written} is free, register it and redirect it to ${input.domain}.`,
  };
}

/**
 * When most of the answers that used the listed sites came from one AI that never named the company: "Perplexity gave 4 of the 5
 * answers that used them, and it never named you." Then the entries there matter most for that AI. Empty otherwise.
 */
function listingEngineLine(input: StepInput, shown: readonly StepListing[]): string {
  const answers = new Map<string, Engine>();
  for (const listing of shown) for (const use of listing.uses ?? []) answers.set(use.answer, use.engine);
  if (answers.size < 2) return "";
  const perEngine = new Map<Engine, number>();
  for (const engine of answers.values()) perEngine.set(engine, (perEngine.get(engine) ?? 0) + 1);
  const [engine, count] = [...perEngine.entries()].sort((a, b) => b[1] - a[1])[0]!;
  const row = input.engines.find((e) => e.engine === engine);
  if (!row || row.mentioned.total === 0 || row.mentioned.hits > 0 || count * 2 <= answers.size) return "";
  const them = shown.length === 1 ? "it" : "them";
  const share = count === answers.size ? `all ${count} answers` : `${count} of the ${answers.size} answers`;
  return ` ${row.label} gave ${share} that used ${them}, and it never named you.`;
}

function listingStep(input: StepInput): Candidate | null {
  const listings = (input.listings ?? []).filter((l) => l.count > 0);
  const first = listings[0];
  if (!first) return null;
  const total = input.overall.mentioned.total;
  const used = (l: StepListing) => (total > 0 ? `${l.count} of ${total} answers` : times(l.count));
  const link = (l: StepListing): StepLink => ({ lead: "Website", label: l.label, url: `https://${l.site}/` });
  if (first.brandListed) {
    return {
      id: "listing",
      advice: "listing",
      title: `Ask for reviews on ${first.label}`,
      detail: `You are on ${first.label} already: ask your customers for reviews there. The AIs used ${first.label} in ${used(first)}.`,
      links: [link(first)],
    };
  }
  // Every directory the step names gets its link; one where the brand shows already is left out of "look up your company"
  const shown = listings.filter((l) => !l.brandListed).slice(0, 3);
  const rest = shown.slice(1);
  const more = rest.length > 0 ? `, ${joinList(rest.map((l) => `${l.label} in ${l.count}`))}` : "";
  const one = shown.length === 1;
  return {
    id: "listing",
    advice: "listing",
    title: one ? `Check your profile on ${first.label}` : `Check your entries on ${joinList(shown.map((l) => l.label))}`,
    detail: `The AIs used ${first.label} in ${used(first)}${more}.${listingEngineLine(input, shown)} Look up your company ${one ? "there" : "on each of them"}: add it if it is missing, or complete it and ask your customers for reviews. Check first whether an entry costs anything.`,
    links: shown.map(link),
    ...(one ? {} : { linksLead: "Websites" }),
  };
}

/** The address of a page without "www." and the final slash, to tell two links to the same page apart. */
function samePage(a: string, b: string): boolean {
  const key = (url: string) => {
    try {
      const u = new URL(url);
      return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
    } catch {
      return url.toLowerCase();
    }
  };
  return key(a) === key(b);
}

/** The website of a competitor and, when it is another address, one page of it; never two links to the same address. */
function competitorLinks(c: StepCompetitor, page: { url: string; label: string } | null, lead = "Page the AIs used most"): StepLink[] {
  const links: StepLink[] = [];
  const site = c.domain ? `https://${c.domain}/` : null;
  if (site) links.push({ lead: "Its website", label: readableHost(c.domain!), url: site });
  if (page && !(site && samePage(page.url, site))) links.push({ lead, label: page.label, url: page.url });
  return links;
}

/** The words of a topic that say something (4 letters or more, small words left out), folded. */
function topicWords(topic: string): string[] {
  return topic
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => [...w].length >= 4 && !FILLER.has(w.toLowerCase()))
    .flatMap(folded);
}

/** How many words of a topic a page has in its name or its address ("Massivholzmöbel" has "Möbel" and "Holz"). */
function topicScore(page: { url: string; label: string }, words: readonly string[]): number {
  let path = page.url;
  try {
    path = new URL(page.url).pathname;
  } catch {
    // keep the address as it is
  }
  const tokens = folded(`${page.label} ${path}`)
    .flatMap((text) => text.split(/[^\p{L}\p{N}]+/u))
    .filter((token) => token.length >= 4);
  const stem = (word: string) => (word.length > 5 ? word.replace(/(?:en|er|e|n|s)$/, "") : word);
  return new Set(words.filter((w) => tokens.some((t) => t.includes(w) || w.includes(stem(t))))).size;
}

/**
 * The competitor to look at and its page (round 8): among the companies named more often than you, the first whose page the AIs
 * used (in 2 answers or more) is about the topic of a question where you were weak ("Massivholzmöbel" for "Möbel aus Holz"),
 * not simply the one named most, which may build kitchens. Without such a page: the one named most, with its page used most.
 */
function modelCompetitor(input: StepInput): { competitor: StepCompetitor; page: CompetitorPage | null; topic: StepQuestion | null } | null {
  const own = input.overall.mentioned.hits;
  const ahead = input.competitors.filter((c) => c.count > own);
  const pool = ahead.length > 0 ? ahead : input.competitors.slice(0, 1);
  const first = pool[0];
  if (!first) return null;
  const weak = input.questions.filter(isWeak).flatMap((q) => {
    const topic = topicOf(q.question);
    return topic ? [{ q, words: topicWords(topic) }] : [];
  });
  for (const competitor of pool) {
    let best: { page: CompetitorPage; score: number; q: StepQuestion } | null = null;
    for (const page of competitor.pages ?? []) {
      if (page.count < 2 || page.home) continue;
      for (const { q, words } of weak) {
        const score = topicScore(page, words);
        if (score > 0 && (!best || score > best.score || (score === best.score && page.count > best.page.count))) best = { page, score, q };
      }
    }
    if (best) return { competitor, page: best.page, topic: best.q };
  }
  const top = first.topPage ?? null;
  return { competitor: first, page: top ? { ...top, home: first.domain ? samePage(top.url, `https://${first.domain}/`) : false } : null, topic: null };
}

function competitorStep(input: StepInput): Candidate | null {
  const model = modelCompetitor(input);
  if (!model) return null;
  const { competitor, page, topic } = model;
  const own = input.overall.mentioned.hits;
  const named = `It was named in ${times(competitor.count)}, you in ${own === 0 ? "none" : own}.`;
  if (page && topic) {
    const t = topicOf(topic.question)!;
    const you = topic.named === 0 ? "where no AI named you" : `where you were named in only ${topic.named} of ${topic.counted}`;
    return {
      id: "competitor",
      advice: "compare",
      title: `See why the AIs name ${companyName(competitor.key)}`,
      detail: `${named} The AIs used its page "${page.label}" in ${times(page.count)}. It is about "${t}", ${you}. Look at what that page shows and yours does not: ${whatToShow(input)}.`,
      links: competitorLinks(competitor, page, "Its page"),
    };
  }
  const used =
    page && page.count >= 2 ? (page.home ? ` The AIs used its homepage in ${times(page.count)}.` : ` The AIs used its page "${page.label}" in ${times(page.count)}.`) : "";
  return {
    id: "competitor",
    advice: "compare",
    title: `See why the AIs name ${companyName(competitor.key)}`,
    detail: `${named}${used} Look at its website: ${whatToShow(input)}. If it shows something you do not, add it to yours.`,
    links: competitorLinks(competitor, page),
  };
}

/** For a strong result: the competitor named most, and the question where it is as strong as the company or stronger. */
function catchUpStep(input: StepInput): Candidate | null {
  const first = input.competitors[0];
  if (!first?.perQuestion) return null;
  let best: { index: number; them: number; you: number } | null = null;
  input.questions.forEach((q, index) => {
    const them = first.perQuestion?.[index] ?? 0;
    if (q.counted <= 0 || them <= 0 || them < q.named) return;
    if (!best || them - q.named > best.them - best.you || (them - q.named === best.them - best.you && them > best.them)) {
      best = { index, them, you: q.named };
    }
  });
  const found = best as { index: number; them: number; you: number } | null;
  if (!found) return null;
  const q = input.questions[found.index]!;
  // The page of it the AIs used most for this very question (round 8: the MCP page for the MCP question, not the pricing page)
  let questionPage: CompetitorPage | null = null;
  for (const page of first.pages ?? []) {
    const n = page.perQuestion?.[found.index] ?? 0;
    if (n > 0 && !page.home && (!questionPage || n > (questionPage.perQuestion?.[found.index] ?? 0))) questionPage = page;
  }
  const own = input.overall.mentioned.hits;
  const total = input.overall.mentioned.total;
  const standing = first.count > own ? "more than you" : first.count === own ? "as often as you" : "the most after you";
  return {
    id: "catch-up",
    advice: "compare",
    title:
      found.them > found.you
        ? `See where ${companyName(first.key)} was named more often than you`
        : `See where ${companyName(first.key)} was named as often as you`,
    detail: `${companyName(first.key)} was named in ${first.count} of ${total} answers, ${standing}. For ${quoted(q)} it was named ${
      found.them > found.you ? "more often than you" : "as often as you"
    }: ${found.them} of ${q.counted} answers, you ${found.you} of ${q.counted}. Look at what its website shows on this.`,
    links: questionPage ? competitorLinks(first, questionPage, "Its page for this question") : competitorLinks(first, first.topPage ?? null),
  };
}

function engineGapStep(input: StepInput): Candidate | null {
  const measured = input.engines.filter((e) => e.mentioned.total > 0);
  if (measured.length < 2) return null;
  let worst = measured[0]!;
  let best = measured[0]!;
  for (const e of measured) {
    if (e.mentioned.share < worst.mentioned.share) worst = e;
    if (e.mentioned.share > best.mentioned.share) best = e;
  }
  // Only a gap the numbers can carry: the two ranges must not overlap
  if (worst === best || intervalsOverlap(worst.mentioned.ci95, best.mentioned.ci95)) return null;
  // An AI that used the own website can reach it: a robot or listing tip would send the owner the wrong way
  if ((worst.cited?.hits ?? 0) > 0) return null;
  const gap = `${worst.label} named you in ${worst.mentioned.hits} of ${worst.mentioned.total} answers, ${best.label} in ${best.mentioned.hits} of ${best.mentioned.total}.`;
  const blocked = botsOf(blockedBots(input), worst.engine);
  if (blocked.length > 0) {
    return {
      id: "engine-gap",
      advice: "robots",
      title: `Close the gap on ${worst.label}`,
      detail: `${gap} Your website tells the search robot of ${worst.label} not to read it. Allow it.`,
      developer: `robots.txt blocks ${joinList(blocked)}. Remove the rules that block ${blocked.length === 1 ? "it" : "them"}.`,
    };
  }
  // Without a blocked robot only Gemini has a reason the check can name: it finds websites through Google
  if (worst.engine !== "gemini") return null;
  return {
    id: "engine-gap",
    advice: "index",
    title: `Close the gap on ${worst.label}`,
    detail: `${gap} Gemini finds websites through Google. Make sure Google lists your main pages.`,
    developer: "Check in Google Search Console that the key pages are indexed.",
  };
}

function citeStep(input: StepInput, strong: boolean): Candidate | null {
  const { mentioned, cited } = input.overall;
  const named = input.namedAndUsed?.named ?? mentioned.hits;
  const used = input.namedAndUsed?.used ?? Math.min(cited.hits, mentioned.hits);
  if (named === 0 || used * 2 > named) return null;
  const read =
    used === 0 ? "but none of these answers had used your own website" : `but only ${used} of these answers had used your own website`;
  // AIs that named the company and never used its website, when not all of them: "Claude named you 4 times and never used your website."
  const never = input.engines.filter((e) => e.mentioned.hits > 0 && e.cited !== undefined && e.cited.total > 0 && e.cited.hits === 0);
  const timesText = (n: number) => (n === 1 ? "once" : `${n} times`);
  let neverText = "";
  if (never.length > 0 && never.length < input.engines.length) {
    const counts = new Set(never.map((e) => e.mentioned.hits));
    neverText =
      never.length === 1
        ? ` ${never[0]!.label} named you ${timesText(never[0]!.mentioned.hits)} and never used your website.`
        : counts.size === 1
          ? ` ${joinList(never.map((e) => e.label))} named you ${timesText(never[0]!.mentioned.hits)} each and never used your website.`
          : ` ${joinList(never.map((e) => `${e.label} ${timesText(e.mentioned.hits)}`))} named you, and none of them used your website.`;
  }
  const from = used === 0 ? "came from other websites" : "came mostly from other websites";
  // A local business hears about its homepage; a business that sells online or everywhere about the pages of its product
  const advice = strong
    ? "Make sure the pages about these topics say plainly what you offer and for whom, so the AIs can use them."
    : isLocal(input)
      ? "Make sure your homepage says in plain words what you do, where you work, your price examples and how to reach you."
      : "Make sure the pages about your main topics say plainly what your product does, for whom and what it costs, so the AIs can use them.";
  // Blocked robots get their own step (robotsStep), so this note does not repeat them
  return {
    id: "cite",
    advice: "cite",
    // "The basics" fits a local business; a strong result or a product hears what it is about
    title: strong || !isLocal(input) ? "Get the AIs to use your own website" : "Put the basics on your own website",
    detail: `You were named in ${times(named)}, ${read}.${neverText} What they said about you ${from}. ${advice}`,
  };
}

/**
 * For a strong result: the questions where the AIs named the company but often not first, who came before it there, and the
 * pages of the company named first most often that those answers used, with links. Up to 3 questions, most to gain first.
 */
function aheadStep(input: StepInput): Candidate | null {
  const candidates = input.questions
    .map((q, index) => ({ q, index }))
    .filter(({ q }) => q.places !== undefined && q.places.known > q.places.first && (q.ahead?.length ?? 0) > 0);
  if (candidates.length === 0) return null;
  const known = input.questions.reduce((n, q) => n + (q.places?.known ?? 0), 0);
  const first = input.questions.reduce((n, q) => n + (q.places?.first ?? 0), 0);
  const gap = (q: StepQuestion) => (q.places?.known ?? 0) - (q.places?.first ?? 0);
  const picked = [...candidates]
    .sort((a, b) => gap(b.q) - gap(a.q) || a.index - b.index)
    .slice(0, 3)
    .sort((a, b) => a.index - b.index);
  const items: StepItem[] = picked.map(({ q }) => {
    const places = q.places!;
    const firsts = places.first === 0 ? "first in none" : `first in ${places.first}`;
    // The first three and those tied with the third, so a tie is never cut off silently (round 8: Fillout next to Google Forms)
    const all = q.ahead ?? [];
    const third = all[2];
    const ahead = third ? [...all.slice(0, 3), ...all.slice(3).filter((c) => c.count === third.count)] : all;
    const named = ahead.map((c) => `${companyName(c.key)} (${times(c.count)})`);
    const before =
      named.length <= MAX_NAMES_IN_LINE ? joinList(named) : `${named.slice(0, MAX_NAMES_IN_LINE - 1).join(", ")} and ${named.length - (MAX_NAMES_IN_LINE - 1)} others`;
    const lead = ahead[0]!;
    const pages = lead.pages;
    const read =
      pages.length > 0
        ? ` The AIs used ${pages.length === 1 ? "this page" : "these pages"} of ${companyName(lead.key)} there.`
        : "";
    return {
      question: `${quoted(q)} (named in ${q.named} of ${q.counted}, ${firsts})`,
      tip: `Named before you: ${before}.${read}`,
      ...(pages.length > 0 ? { links: pages.map((page) => ({ lead: "Page", label: page.label, url: page.url })) } : {}),
    };
  });
  const firstText =
    first === 0 ? `but never first: in all ${known} answers that named you, another company came before you` : `but first in only ${first} of the ${known} answers that named you`;
  return {
    id: "ahead",
    advice: "ahead",
    title: "See who the AIs name before you",
    detail: `The AIs named you often, ${firstText}. Below, who came before you and their pages the AIs used: compare them with yours.`,
    items,
  };
}

/** Only when robots.txt was read and blocks AI search robots: which AIs that keeps out, and the robots by name for the developer. */
function robotsStep(input: StepInput): Candidate | null {
  const bots = blockedBots(input);
  if (bots.length === 0) return null;
  const engines = blockedEngines(bots).map((e) => ENGINE_LABELS[e]);
  const who = engines.length > 0 ? `the search robots of ${joinList(engines)}` : "some AI search robots";
  const effect = engines.length > 0 ? ` Then ${engines.length === 1 ? "this AI" : "these AIs"} cannot use your website to answer.` : "";
  return {
    id: "robots",
    advice: "robots",
    title: "Let AI search robots read your website",
    detail: `Your website tells ${who} not to read it.${effect} Ask whoever looks after your website to allow them.`,
    developer: `robots.txt blocks ${joinList(bots)} for all pages. Remove these Disallow rules.`,
  };
}

const remeasure: Candidate = {
  id: "remeasure",
  advice: "remeasure",
  title: "Measure again in 30 days",
  detail:
    "This check found nothing that needs fixing. AI answers change as the models and the web change. A new free check of this website is possible 30 days after this one. It writes new questions, so its numbers can differ for that reason too.",
  developer: "The open source command line tool can ask every question up to five times (--runs 5) for a clearer picture.",
};

const retry: Candidate = {
  id: "retry",
  advice: "retry",
  title: "Run the check again",
  detail: "None of the AIs gave a usable answer this time, so there is nothing to count yet. You can start a new check of the same website right away.",
};

/** No other company was named more often than the company (and it was named at all). */
const leading = (input: StepInput) =>
  input.overall.mentioned.hits > 0 && input.competitors.every((c) => c.count <= input.overall.mentioned.hits);

/** One to four steps, most useful first, each with its reason from this check. */
export function nextSteps(input: StepInput): NextStep[] {
  const { mentioned } = input.overall;
  const strong = isStrong(input);
  let candidates: (Candidate | null)[];
  if (mentioned.total === 0) {
    candidates = [retry, robotsStep(input), contactStep(input, false), titleStep(input)];
  } else if (strong) {
    candidates = [
      questionStep(input, true),
      contactStep(input, false),
      robotsStep(input),
      misspelledStep(input),
      engineGapStep(input),
      aheadStep(input),
      catchUpStep(input),
      citeStep(input, true),
      titleStep(input),
    ];
  } else {
    const listing = listingStep(input);
    // A local business: a directory used in 2 answers or more comes before the comparison with a competitor
    const early = listing !== null && isLocal(input) && (input.listings?.[0]?.count ?? 0) >= 2;
    // When no other company was named more often, "see why the AIs name …" would be wrong: where it keeps up instead
    const compare = leading(input) ? catchUpStep(input) : competitorStep(input);
    // The homepage step on top takes the broadest question and the topic of the whole website; the question step the rest
    const contact = contactStep(input, true);
    candidates = [
      contact,
      questionStep(input, false, contact !== null),
      robotsStep(input),
      titleStep(input),
      misspelledStep(input),
      engineGapStep(input),
      early ? listing : null,
      compare,
      early ? null : listing,
      citeStep(input, false),
    ];
  }

  const out: Candidate[] = [];
  for (const step of candidates) {
    if (step && !out.some((s) => s.id === step.id || s.advice === step.advice)) out.push(step);
    if (out.length === 4) break;
  }
  if (out.length === 0) out.push(remeasure);
  return out.map(({ advice: _advice, ...step }) => step);
}
