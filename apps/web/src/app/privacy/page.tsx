import type { Metadata } from "next";
import { DraftBanner } from "@/components/draft-banner";
import { CACHE_DAYS, CHECKS_PER_IP_PER_DAY, IP_HASH_KEEP_DAYS, RESULT_KEEP_DAYS } from "@/lib/limits";
import { dataRegion, OPERATOR } from "@/lib/operator";

export const metadata: Metadata = { title: "Privacy", robots: { index: false, follow: true } };

export default function PrivacyPage() {
  const region = dataRegion();
  return (
    <section className="container narrow legal">
      <DraftBanner />
      <h1>Privacy notice</h1>
      <p>
        This notice explains which personal data Seenstat processes, why, for how long, and who helps us with it. It follows the
        Swiss Federal Act on Data Protection (FADP) and, where it applies, the EU General Data Protection Regulation (GDPR).
      </p>

      <h2>Who is responsible</h2>
      <p>
        {OPERATOR.name}, {OPERATOR.street}, {OPERATOR.city}, {OPERATOR.country}. Email: {OPERATOR.email}. Write to this
        address for any question about your data.
      </p>

      <h2>What we process, why and for how long</h2>
      <ul>
        <li>
          <strong>Free check.</strong> The website address you enter, the country of its customers, the time of the check, the questions we
          wrote, the answers of the AIs and the result. We need this to run the check and show you the result, and to show the
          same result again for {CACHE_DAYS} days instead of measuring again. A check is about a website; we do not ask for your
          name or email address. Anyone with the link to a result, and anyone who checks the same website within {CACHE_DAYS}{" "}
          days, can see it. <em>Kept for {RESULT_KEEP_DAYS} days after the check, then deleted automatically.</em>
        </li>
        <li>
          <strong>Badge.</strong> A result page offers a badge to put in a README or on a website. It shows only the public number
          of its result page: how many answers of the newest check of that website named it. It holds nothing else and stores
          nothing; loading it is an ordinary request, recorded only in the technical logs below.
        </li>
        <li>
          <strong>Your IP address, only as a scrambled code.</strong> We do not store your IP address ourselves; our hosting
          provider keeps it in its technical logs for a few days (see below). We turn it into a code
          with a secret value (a one way hash) that cannot be turned back into the address, and use it only to allow{" "}
          {CHECKS_PER_IP_PER_DAY} new checks per visitor and day and to keep the waitlist free of abuse.{" "}
          <em>Kept for {IP_HASH_KEEP_DAYS} days, then removed automatically.</em>
        </li>
        <li>
          <strong>Waitlist.</strong> Your email address, the name of your agency, the number of clients, your agency website if
          you enter it, and the time. We use it only to send you one email when the agency plan opens. We never contact your
          clients and never use your details for anything else.{" "}
          <em>Kept until the agency plan opens and we have told you, or until you ask us to delete it, whichever comes first.</em>
        </li>
        <li>
          <strong>Technical logs.</strong> Our hosting provider records technical data of each request, such as the IP address,
          the time, the page and the browser, to run the service and keep it secure.{" "}
          <em>
            Kept for at most 3 days, as set by Vercel: its documentation on runtime logs names 1 hour to 3 days, depending on the
            plan.
          </em>
        </li>
      </ul>
      <p>
        We use no cookies for tracking or advertising and no analytics. Our forms are protected by Cloudflare Turnstile, a
        robot check that tells people from bots; it may keep technical data in your browser that it needs for this check. We do
        not sell data, do not pass it on for advertising and make no automated decisions about you.
      </p>

      <h2>Legal basis</h2>
      <p>
        Where the GDPR applies: the free check, the scrambled IP code and the technical logs rest on our legitimate interest in
        offering a free service and protecting it against abuse (Art. 6(1)(f) GDPR). The waitlist rests on your consent when
        you sign up (Art. 6(1)(a) GDPR); you can withdraw it at any time by writing to us.
      </p>

      <h2>Who processes data for us</h2>
      <ul>
        <li>
          <strong>Vercel Inc., USA:</strong> hosting of this website, including the technical logs.
        </li>
        <li>
          <strong>Neon, LLC (a Databricks company), USA:</strong> stores the checks and the waitlist. Our database runs in
          the region {region}.
        </li>
        <li>
          <strong>OpenRouter, Inc., USA:</strong> passes our questions to the AI providers. We send the website address and the
          questions we wrote, no data about you.
        </li>
        <li>
          <strong>AI providers through OpenRouter, all in the USA:</strong> OpenAI (ChatGPT), Anthropic (Claude), Google
          (Gemini) and Perplexity. They receive the questions and may read public pages of the checked website through their
          web search.
        </li>
        <li>
          <strong>Cloudflare, Inc., USA (Turnstile, the robot check):</strong> checks that a form is sent by a person and not by
          a bot. For this Cloudflare processes your IP address and technical data of your browser.
        </li>
      </ul>

      <h2>Data abroad</h2>
      <p>
        Some of these providers are in the USA. We make sure your data is protected there as the law requires: where a provider
        is certified under the EU-US Data Privacy Framework and the Swiss-US Data Privacy Framework, the transfer relies on
        that framework (for Neon through its parent company Databricks, Inc.); otherwise it relies on the
        standard contractual clauses of the European Commission, which the Swiss Federal Data Protection and Information
        Commissioner (FDPIC) recognises.
      </p>

      <h2>Your rights</h2>
      <p>
        Under the FADP and the GDPR you can ask which data we hold about you and get a copy, have wrong data corrected, have
        data deleted, restrict or object to processing, receive data you gave us in a common format, and withdraw your consent
        at any time. Write to {OPERATOR.email}. We do not know who started a check, so tell us the website or the link of the
        result you want deleted.
      </p>
      <p>
        You can also complain to the Federal Data Protection and Information Commissioner (FDPIC) in Switzerland, or to a data
        protection authority in the EU where the GDPR applies.
      </p>

      <h2>Changes</h2>
      <p>We update this notice when the service changes. Version of 2 December 2026.</p>
    </section>
  );
}
