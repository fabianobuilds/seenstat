import Link from "next/link";
import { CheckForm } from "@/components/check-form";
import { ExampleTerminal } from "@/components/example-terminal";
import { AGENCY_FEATURES, AGENCY_PRICE, AGENCY_STATUS, CLIENT_LIST_PROMISE } from "@/lib/agency";
import { exampleTexts } from "@/lib/example";
import { CACHE_DAYS, CHECKS_PER_IP_PER_DAY, ENGINES, IP_HASH_KEEP_DAYS, QUESTION_COUNT, RESULT_KEEP_DAYS } from "@/lib/limits";
import { modelsText } from "@/lib/models";
import { reportEmail } from "@/lib/operator";
import { jsonLd, structuredData } from "@/lib/seo";
import { LICENSE_URL, REPO_URL } from "@/lib/site";

// The model names appear once on this page, in the answer to "Which models do you ask?".
const FREE_MODELS = modelsText("cheap");
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const word = (n: number) => WORDS[n] ?? String(n);
const EXAMPLE = exampleTexts();
const DESCRIPTION =
  "Free check: see how often ChatGPT, Claude, Gemini and Perplexity name your company when a customer asks, and whom they recommend instead.";

const FAQ: { q: string; a: string; points?: string[]; removal?: boolean }[] = [
  {
    q: "Is it really free?",
    a: `Yes. No sign-up, no payment. Each check costs us money, so you can check up to ${CHECKS_PER_IP_PER_DAY} different websites per day. The same website can be checked again after ${CACHE_DAYS} days. On busy days all free checks for the day may be used up; then please try again tomorrow.`,
  },
  {
    q: "How is this different from tools like Profound or Peec?",
    a: "Those are paid services for marketing teams. Seenstat does a smaller job, in the open:",
    points: [
      "The check here is free and needs no sign-up.",
      "The code is open source: you can see how every number is counted, and run it yourself.",
      "You can read every answer the AIs gave, with your name marked.",
      "Every number comes with the range it would likely fall in, not a single score.",
      "With your own OpenRouter key you choose the questions and pay the AI providers directly.",
    ],
  },
  {
    q: "Can I check again after I change my website?",
    a: `Yes, ${CACHE_DAYS} days after the last check. Until then you see the last result with its date. That keeps the check free for everyone.`,
  },
  {
    q: "Why can the result change when I check again?",
    a: "AI answers are not fixed. The same question can get a different answer an hour later, and a new check writes new questions. That is why we do not just say yes or no: we show how often you were named, for which questions, and the range that number would likely fall in if the same questions were asked again.",
  },
  {
    q: "Which models do you ask?",
    a: `A fast, low-cost model of each AI: ${FREE_MODELS}, each with live web search. These are not the largest models: people who pay for ChatGPT, Claude or Gemini may get answers from larger ones.`,
  },
  {
    q: "What counts as being named?",
    a: "When an answer mentions your company name or your web address, you count as named. We take your company name from your website and show it with the result. Named is not always recommended: an answer can also name you in a comparison or as an alternative, and the result says your place in each answer. Every answer can be read on the result page, with your name marked.",
  },
  {
    q: "Which country do you measure?",
    a: "By default the country of your customers follows the ending of your web address: .ch is Switzerland, .de Germany, .com the United States. You can choose another country next to the input. The questions are asked in the language of that country.",
  },
  {
    q: "Who can see my result?",
    a: `Anyone with the link. Anyone who enters your website in the next ${CACHE_DAYS} days also sees this result, for example a competitor. Results are not listed anywhere, are hidden from search engines and are deleted after ${RESULT_KEEP_DAYS} days.`,
    removal: true,
  },
  {
    q: "What do you store?",
    a: `The website you checked, the questions, the AI answers and the result, for ${RESULT_KEEP_DAYS} days. To count your ${CHECKS_PER_IP_PER_DAY} checks per day we keep a scrambled code of the address of your internet connection (IP address) for ${IP_HASH_KEEP_DAYS} days; it cannot be turned back into the address. We do not store the address itself; our hosting provider keeps it in its technical logs for a few days. No account, no tracking. A robot check by Cloudflare protects the form.`,
  },
];

export default function HomePage() {
  const email = reportEmail();
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structuredData(DESCRIPTION)) }} />
      <section className="container hero">
        <div className="hero-text">
          <h1>Do AI assistants recommend your company?</h1>
          <p className="lead">
            Enter your website. In one to two minutes you see how often ChatGPT, Claude, Gemini and Perplexity name your
            company when a customer asks, and whom they recommend instead.
          </p>
          <CheckForm />
          <p className="fine after-form">
            Free, no sign-up. <Link href="/privacy">What we store</Link>
          </p>
          <p className="fine">
            Developer? You can also <Link href="#open-source">run it on your own computer</Link>.
          </p>
        </div>
        <ExampleTerminal />
      </section>

      <section className="container section" id="how">
        <h2>How it works</h2>
        <ol className="steps">
          <li>
            <h3>We write the questions your customers ask</h3>
            <p>
              From your website we work out what you offer and where. Then we write {word(QUESTION_COUNT)} questions a customer
              might ask, like &ldquo;Which carpenter in Bern do you recommend?&rdquo; Your company name is not in the questions.
            </p>
          </li>
          <li>
            <h3>We ask {word(ENGINES.length)} AIs with live web search</h3>
            <p>
              ChatGPT, Claude, Gemini and Perplexity each answer every question, so a check has {QUESTION_COUNT * ENGINES.length}{" "}
              answers. We reach them through OpenRouter, a service that passes questions on to the AI providers, each with live
              web search. Answers this way can differ a little from what the apps show.
            </p>
          </li>
          <li>
            <h3>We count, and show how sure we are</h3>
            <p>
              The same question can get a different answer an hour later. So we count how often you are named, for which
              questions, the range that number would likely fall in if they were asked again, and how you rank against the
              companies named most. You can read every answer on the result page.
            </p>
          </li>
        </ol>
      </section>

      <section className="container section narrow" id="open-source">
        <h2>Open source</h2>
        <p>
          You do not need this for the free check. If you build software: the code that measures is free and public (
          <a href={LICENSE_URL}>license</a>). Run it on your own computer with your own OpenRouter key, in the terminal or as a
          tool for AI assistants (MCP). You pay the AI providers a few cents per answer: the example check above cost{" "}
          {EXAMPLE.costPerAnswers}. Every number on this site comes from the same code.
        </p>
        <pre className="code-block" aria-label="Commands">
          <code>
            <span className="code-comment"># check a website from your terminal</span>
            {"\n"}npx seenstat check yourcompany.com
            {"\n\n"}
            <span className="code-comment"># let Claude Code run checks for you</span>
            {"\n"}claude mcp add seenstat -- npx -y seenstat mcp
          </code>
        </pre>
        <a className="button-secondary" href={REPO_URL}>
          View the code on GitHub
        </a>
      </section>

      <section className="container section narrow" id="agencies">
        <h2>For agencies</h2>
        <p>
          Follow the AI visibility of all your clients over time and see which competitors the AIs prefer. {AGENCY_STATUS}
        </p>
        <ul className="feature-list">
          {AGENCY_FEATURES.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
        <p className="muted">{AGENCY_PRICE}</p>
        <p className="fine">{CLIENT_LIST_PROMISE}</p>
        <Link className="button" href="/waitlist">
          Join the waitlist
        </Link>
      </section>

      <section className="container section narrow faq" id="faq">
        <h2>Questions and answers</h2>
        {FAQ.map((item) => (
          <details key={item.q}>
            <summary>{item.q}</summary>
            <p>
              {item.a}
              {item.removal && email && (
                <>
                  {" "}
                  Want it removed sooner? <a href={`mailto:${email}?subject=${encodeURIComponent("Remove a result")}`}>Write to us with the link</a>.
                </>
              )}
            </p>
            {item.points && (
              <ul className="faq-points">
                {item.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            )}
          </details>
        ))}
      </section>
    </>
  );
}
