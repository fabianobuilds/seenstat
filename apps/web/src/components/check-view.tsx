"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { readableHost } from "@/lib/address";
import { answers, joinList, keepUnits, MAX_NAMES_IN_LINE, measuredAt, measuredOn, namesInLine, ordinal } from "@/lib/format";
import { CACHE_DAYS, ENGINE_NAMES, ENGINES, RESULT_KEEP_DAYS } from "@/lib/limits";
import type { CheckView as View, EngineRow, NamedBy, QuestionView, ResultView, SiteCount, TiedMore } from "@/lib/view";
import { Address } from "./address";
import { AnswersList } from "./answers-list";
import { CheckForm } from "./check-form";
import { type BadgeLinks, ReadmeBadge } from "./readme-badge";
import { ReminderButton } from "./reminder-button";
import { ShareButton } from "./share-button";

const POLL_MS = 2000;

/** Where "Report this result" sends a mail to, when the operator set an address. */
export interface ReportLink {
  email: string;
  pageUrl: string;
}

/** "7 answers" that stays on one line when the count wraps on a phone ("named in" / "7 answers"). */
const answersTogether = (n: number) => answers(n).replace(" ", "\u00a0");

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const word = (n: number) => WORDS[n] ?? String(n);

export function CheckView({
  initial,
  reused = false,
  report = null,
  badge = null,
  example = false,
}: {
  initial: View;
  reused?: boolean;
  report?: ReportLink | null;
  /** The badge for READMEs ("Show it in your README"), shown once the check is done; never on the example. */
  badge?: BadgeLinks | null;
  /** The stored example of the home page (/example): no polling, no dates for a new check, no report link. */
  example?: boolean;
}) {
  const [view, setView] = useState(initial);
  const [lost, setLost] = useState(false);
  const running = view.status === "queued" || view.status === "running";

  useEffect(() => {
    if (!running) return;
    let stopped = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch(`/api/check/${encodeURIComponent(view.id)}`, { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        const next = (await response.json()) as View;
        if (stopped) return;
        failures = 0;
        setLost(false);
        setView(next);
        if (next.status === "queued" || next.status === "running") timer = setTimeout(poll, POLL_MS);
      } catch {
        if (stopped) return;
        failures += 1;
        if (failures >= 3) setLost(true);
        timer = setTimeout(poll, POLL_MS * Math.min(failures + 1, 5));
      }
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [running, view.id]);

  return (
    <div className="container check">
      <p className="eyebrow">AI visibility check</p>
      <h1 className="check-domain">{readableHost(view.domain)}</h1>
      {example && (
        <div className="notice" role="note">
          <p>
            <strong>Example.</strong> A real free check of {readableHost(view.domain)} from {measuredOn(view.createdAt)}, stored as it
            was. Every number and every answer below comes from that one run.
            {view.result && (
              <>
                {" "}
                &ldquo;You&rdquo; on this page means {view.result.brandName}, the company that was checked.
              </>
            )}
          </p>
        </div>
      )}
      {view.fake && (
        <div className="notice" role="note">
          <p>
            <strong>Example data.</strong> This result comes from the built-in test engine, not from real AI answers.
          </p>
        </div>
      )}
      {view.status === "done" && !example && <CheckDates view={view} reused={reused} />}
      {running && reused && (
        <p className="fine">A check of this website started a moment ago. You see its progress here.</p>
      )}
      {running && <Progress view={view} lost={lost} />}
      {view.status === "failed" && <Failed view={view} reused={reused} />}
      {view.status === "done" && view.result && (
        <Result view={view} result={view.result} report={example ? null : report} badge={example ? null : badge} example={example} />
      )}
    </div>
  );
}

function Failed({ view, reused }: { view: View; reused: boolean }) {
  const message = view.error?.message ?? "The check could not finish.";
  return (
    <div className="notice error" role="alert">
      {reused ? (
        <p>
          <strong>This website could not be checked a short while ago.</strong> {message}
        </p>
      ) : (
        <p>{message}</p>
      )}
      {view.retryFrom && <p>A new check of this website is possible from {measuredAt(view.retryFrom)}.</p>}
      <p>
        <Link href="/">Check another website</Link>
      </p>
    </div>
  );
}

function CheckDates({ view, reused }: { view: View; reused: boolean }) {
  const text = `This check ran on ${measuredOn(view.createdAt)}. A new check of this website is possible from ${measuredOn(view.nextCheckFrom)}.`;
  if (!reused) return <p className="fine check-dates">{text}</p>;
  return (
    <div className="notice" role="note">
      <p>
        <strong>{text}</strong>
      </p>
      <p className="muted">
        This website was checked in the last {CACHE_DAYS} days, so you see that result instead of a new one. That keeps the
        check free.
      </p>
    </div>
  );
}

function Progress({ view, lost }: { view: View; lost: boolean }) {
  const progress = view.progress;
  const total = progress?.total ?? 0;
  const done = progress?.done ?? 0;
  // After the last answer the core reads the names of the recommended providers (10 to 20 seconds)
  const readingNames = progress?.stage === "answers" && total > 0 && done >= total;
  const stage = readingNames
    ? "All answers are in. Reading which companies the AIs recommended."
    : progress?.stage === "answers"
      ? "Asking the AIs your customers' questions."
      : progress?.stage === "questions"
        ? "Reading your website and writing the questions your customers ask."
        : "Starting the check.";
  const share = total > 0 ? done / total : 0;
  const questions = progress?.questions ?? [];
  return (
    <div className="card" aria-live="polite">
      <p>
        <strong>{stage}</strong>
      </p>
      <div
        className="progress-track"
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={0}
        aria-valuemax={total || 1}
        aria-valuenow={done}
      >
        <div className="progress-fill" style={{ width: `${Math.round(share * 100)}%` }} />
      </div>
      <p className="muted">{total > 0 ? `${done} of ${answers(total)} in` : "Preparing"}</p>
      <ul className="engine-progress" aria-label="Answers in per AI">
        {ENGINES.map((engine) => {
          const count = progress?.engines?.[engine];
          const finished = count ? count.done >= count.total && count.total > 0 : false;
          return (
            <li key={engine} className={finished ? "finished" : undefined}>
              <span>{ENGINE_NAMES[engine]}</span>
              <span className="num">{count ? `${count.done} of ${count.total} answers in` : "waiting"}</span>
            </li>
          );
        })}
      </ul>
      {questions.length > 0 && (
        <>
          <p className="small-label">The questions we ask</p>
          <ol className="progress-questions">
            {questions.map((q) => (
              <li key={q} className="break">
                {q}
              </li>
            ))}
          </ol>
        </>
      )}
      <p className="fine">
        This takes one to two minutes. You can close this page: the check keeps running. Copy the address of this page to come
        back later.
      </p>
      <div className="share-row tight">
        <ShareButton label="Copy the address of this page" />
      </div>
      {lost && <p className="form-error">We lost the connection for a moment. Still trying.</p>}
    </div>
  );
}

function EngineLine({ row, alike }: { row: EngineRow; alike: boolean }) {
  const { mentioned, range } = row;
  const [low, high] = mentioned.ci95;
  const counted = mentioned.total > 0;
  const rangeText = range.low === range.high ? `${range.low} of ${mentioned.total}` : `${range.low} to ${range.high} of ${mentioned.total}`;
  return (
    <li className="engine-row">
      <span className="name">{row.label}</span>
      <span className="value">
        {counted ? (
          <>
            {mentioned.hits} of {mentioned.total}
            {!alike && (
              <span className="likely">
                <span className="likely-sep"> · </span>
                {range.low === range.high ? `range ${range.low}` : `range ${range.low} to ${range.high}`}
              </span>
            )}
          </>
        ) : (
          "no usable answer"
        )}
      </span>
      <span
        className="bar"
        role="img"
        aria-label={
          counted
            ? `${row.label} named you in ${mentioned.hits} of ${answers(mentioned.total)}. Likely range for these questions if asked again: ${rangeText}.`
            : `${row.label} gave no usable answer.`
        }
      >
        {counted && (
          <>
            <span className="bar-fill" style={{ width: `${mentioned.share * 100}%` }} />
            <span className="bar-range" style={{ left: `${low * 100}%`, width: `${Math.max(high - low, 0.01) * 100}%` }} />
          </>
        )}
      </span>
    </li>
  );
}

function MoreLine({ more, verb }: { more: TiedMore | null; verb: "named" | "used" }) {
  if (!more) return null;
  const n = more.keys.length + more.others;
  // At most five names in a line, never "and 1 other" (round 8)
  const names = namesInLine(more.keys.map(readableHost), more.others);
  return (
    <p className="fine card-note">
      {n === 1 ? `Also ${verb} in ${answers(more.count)}: ${names}.` : `And ${n} more ${verb} in ${answers(more.count)} each: ${names}.`}
    </p>
  );
}

/** Pages used as often as the last one shown: "Also used in 4 answers: a.ch/x and b.ch." */
function PagesMoreLine({ more }: { more: TiedMore }) {
  const n = more.keys.length + more.others;
  const names = `${joinList(more.keys)}${more.others > 0 ? ` and ${more.others} more` : ""}`;
  return (
    <p className="fine card-note break">
      {n === 1 ? `Also used in ${answers(more.count)}: ${names}.` : `And ${n} more pages used in ${answers(more.count)} each: ${names}.`}
    </p>
  );
}

function SiteList({ title, items, more, empty }: { title: string; items: SiteCount[]; more: TiedMore | null; empty: string }) {
  return (
    <>
      <h3 className="list-heading">{title}</h3>
      {items.length > 0 ? (
        <ol className="ranked">
          {items.map((s) => (
            <li key={s.key}>
              <Address className="key" text={s.label} />
              <span className="count">used in {answersTogether(s.count)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">{empty}</p>
      )}
      <MoreLine more={more} verb="used" />
    </>
  );
}

/** "ChatGPT (as 2nd)" when the place is known, else "ChatGPT". */
const withPlace = (ai: NamedBy) => (ai.place !== null ? `${ai.label} (as ${ordinal(ai.place)})` : ai.label);

/**
 * The other company recommended most for one question: "Other company recommended most: Jotform, in 4 of 4 answers." More than
 * five tied are no "most": "No other company stood out: 7 were recommended in 2 of 4 answers each, among them A, B and C."
 */
export function topOtherText(q: Pick<QuestionView, "topOther">, method: ResultView["competitorMethod"]): string | null {
  const top = q.topOther;
  if (!top || top.keys.length === 0) return null;
  const n = top.keys.length + top.others;
  const names = method === "names";
  if (n > MAX_NAMES_IN_LINE) {
    return `No other ${names ? "company" : "website"} stood out: ${n} were ${names ? "recommended" : "named"} in ${top.count} of ${answers(top.counted)} each, among them ${joinList(top.keys.slice(0, 3))}.`;
  }
  const what = names ? (n === 1 ? "Other company recommended most" : "Other companies recommended most") : n === 1 ? "Other website named most" : "Other websites named most";
  return `${what}: ${namesInLine(top.keys, top.others)}, in ${top.count} of ${answers(top.counted)}${n > 1 ? " each" : ""}.`;
}

/** "Your website was used in 2 of 4 answers." for one question. */
function usedText(q: QuestionView): string {
  if (q.used === 0) return q.counted === 1 ? "The AI did not use your website." : "No AI used your website.";
  return `Your website was used in ${q.used} of ${answers(q.counted)}.`;
}

function ByQuestion({ result }: { result: ResultView }) {
  const withKinds = result.answers.some((q) => q.kind !== null);
  const engineCount = result.engines.filter((e) => e.mentioned.total > 0).length;
  const withPlaces = result.answers.some((q) => q.places.some((p) => p.place !== null));
  return (
    <div className="card">
      <h2>By question</h2>
      {withKinds && (
        <p className="fine">General: what most customers ask first. Your specialty: something special your website offers.</p>
      )}
      {withPlaces && (
        <p className="fine">&ldquo;As 2nd&rdquo; means the answer named one other company before you.</p>
      )}
      <ol className="question-rows">
        {result.answers.map((q) => {
          const other = topOtherText(q, result.competitorMethod);
          return (
            <li key={q.question}>
              <div className="question-row-main">
                <div className="question-row-text">
                  {q.kind && <span className={`kind kind-${q.kind}`}>{q.kind === "general" ? "General" : "Your specialty"}</span>}
                  <p className="question-text break">{q.question}</p>
                </div>
                <span className="question-count">{q.counted > 0 ? `named in ${q.named} of ${q.counted}` : "no usable answers"}</span>
              </div>
              {q.evidence && (
                <p className="fine question-evidence break">
                  Asked because your homepage says: &ldquo;{q.evidence}&rdquo;
                </p>
              )}
              {q.counted > 0 && (
                <p className="fine question-ais">
                  {q.places.length === 0
                    ? "No AI named you."
                    : q.places.length === engineCount && engineCount > 1
                      ? `Named by all ${word(engineCount)}: ${joinList(q.places.map(withPlace))}.`
                      : `Named by ${joinList(q.places.map(withPlace))}.`}{" "}
                  {usedText(q)}
                </p>
              )}
              {other && <p className="fine question-other">{other}</p>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** What to compare after the next check, which writes new questions. The calendar reminder keeps the number (round 8). */
export function compareText(result: ResultView): string {
  const start = "The new check writes new questions from your website, so its numbers can also change for that reason.";
  const general = result.kinds?.general;
  const note = `The reminder below keeps this number for you; this result is deleted after ${RESULT_KEEP_DAYS} days.`;
  if (result.verdictBasis === "general" && general) {
    return `${start} Compare the general questions: this time the AIs named you in ${general.named} of ${answers(general.counted)} to them. ${note}`;
  }
  const { hits, total } = result.overall.mentioned;
  return `${start} Compare the questions about the same topics, not only the total (this time ${hits} of ${answers(total)}). ${note}`;
}

/** The number to compare, for the calendar reminder: "named in 3 of 12 answers to the general questions". */
export function reminderNumber(result: ResultView): string {
  const general = result.kinds?.general;
  if (result.verdictBasis === "general" && general) return `named in ${general.named} of ${answers(general.counted)} to the general questions`;
  const { hits, total } = result.overall.mentioned;
  return `named in ${hits} of ${answers(total)}`;
}

/** The next steps, right under the rating (round 8): what to do comes before the lists that explain it. */
function NextSteps({ steps }: { steps: ResultView["nextSteps"] }) {
  return (
    <div className="card" id="next-steps">
      <h2>Your next steps</h2>
      <ol className="next-steps">
        {steps.map((step) => (
          <li key={step.id}>
            <strong>{step.title}</strong>
            {step.proof && <p className="break step-proof">{step.proof}</p>}
            <p className="break">{step.detail}</p>
            {step.items && step.items.length > 0 && (
              <ul className="step-items">
                {step.items.map((item) => (
                  <li key={item.question} className="break">
                    <span className="step-question">{item.question}</span> {keepUnits(item.tip)}
                    {item.links && item.links.length > 0 && (
                      <span className="step-item-links">
                        {item.links.map((link, i) => (
                          <span key={link.url}>
                            {i > 0 && <span className="muted"> · </span>}
                            <a href={link.url} target="_blank" rel="nofollow noopener noreferrer ugc">
                              <Address text={link.label} />
                            </a>
                          </span>
                        ))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {step.more && <p className="break step-more">{step.more}</p>}
            {step.links && step.links.length > 0 && (
              <p className="step-links">
                {step.linksLead && <>{step.linksLead}: </>}
                {step.links.map((link, i) => (
                  <span key={link.url}>
                    {i > 0 && <span className="muted"> · </span>}
                    {!step.linksLead && <>{link.lead}: </>}
                    <a href={link.url} target="_blank" rel="nofollow noopener noreferrer ugc">
                      <Address text={link.label} />
                    </a>
                  </span>
                ))}
              </p>
            )}
            {step.developer && (
              <p className="dev-note break">
                <span>For your web developer:</span> {step.developer}
              </p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Result({
  view,
  result,
  report,
  badge,
  example,
}: {
  view: View;
  result: ResultView;
  report: ReportLink | null;
  badge: BadgeLinks | null;
  example: boolean;
}) {
  const { mentioned } = result.overall;
  const perEngine = result.answersPerEngine;
  const mail = (subject: string) => (report ? `mailto:${report.email}?subject=${encodeURIComponent(`${subject}: ${report.pageUrl}`)}` : null);
  const reportMail = mail("Report this result");
  const removeMail = mail("Remove this result");
  return (
    <>
      <div className={`card verdict verdict-${result.verdict.level}`}>
        <p className="result-headline">{result.verdict.label}</p>
        {result.verdictIntro && <p className="verdict-intro">{result.verdictIntro}</p>}
        {result.generalLine && (
          <div className="verdict-part">
            <p className="small-label">General questions</p>
            <p className="verdict-count">{result.generalLine}</p>
            {result.rangeLine && <p className="muted">{result.rangeLine}</p>}
          </div>
        )}
        <div className="verdict-part">
          <p className="small-label">All questions</p>
          <p className={result.generalLine ? "verdict-all" : "verdict-count"}>{result.allLine}</p>
          {!result.generalLine && result.rangeLine && <p className="muted">{result.rangeLine}</p>}
          {result.focusLine && <p className="verdict-kinds break">{result.focusLine}</p>}
          {result.rank && <p className="verdict-rank">{keepUnits(result.rank)}</p>}
        </div>
        {result.stoppedByBudget && (
          <p className="fine">The run reached its cost limit early, so fewer answers were counted.</p>
        )}
        <p className="fine verdict-legend">{result.verdictLegend}</p>
        <p className="fine verdict-note">{result.questionsNote}</p>
        <p className="fine verdict-meta">
          {result.counted}. Country of your customers: {result.countryName}.{result.languageNote ? ` ${result.languageNote}` : ""}
        </p>
      </div>

      <NextSteps steps={result.nextSteps} />

      <ByQuestion result={result} />

      <div className="card">
        <h2>By AI</h2>
        <ul className="engine-rows">
          {result.engines.map((row) => (
            <EngineLine key={row.engine} row={row} alike={result.enginesAlike} />
          ))}
        </ul>
        {perEngine > 0 && result.enginesNote && <p className="fine card-note">{result.enginesNote}</p>}
      </div>

      <div className="result-grid two">
        <div className="card">
          <h2>{result.competitorsTitle}</h2>
          {result.competitors.length > 0 ? (
            <ol className="ranked">
              {result.competitors.map((c) => (
                <li key={c.key}>
                  <span className="key">
                    {c.key}
                    {c.domain && c.domain !== c.key.toLowerCase() && <Address className="key-domain" text={readableHost(c.domain)} />}
                  </span>
                  <span className="count">named in {answersTogether(c.count)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">
              {result.competitorMethod === "names" ? "The AIs recommended no other companies." : "The AIs named no other websites."}
            </p>
          )}
          <MoreLine more={result.competitorsMore} verb="named" />
          {result.competitorMethod === "domains" && (
            <p className="fine card-note">
              Counted by the web addresses written in the answers. Companies named without their address are not in this list;
              read the answers below to see them.
            </p>
          )}
        </div>
        <div className="card">
          <h2>Websites the AIs used</h2>
          <p className="fine">The websites the AIs read before they answered.</p>
          <p className="muted own-source">
            Your own website: used in {result.ownUsed.hits} of {answers(result.ownUsed.total)}.
            {result.ownUse ? ` ${result.ownUse}` : ""}
          </p>
          <SiteList
            title="Directories, review sites and platforms"
            items={result.directories}
            more={result.directoriesMore}
            empty="The AIs used no directories, review sites or platforms."
          />
          <SiteList
            title="Websites of other companies"
            items={result.companies}
            more={result.companiesMore}
            empty="The AIs used no websites of other companies."
          />
          {result.pages.length > 0 && (
            <>
              <h3 className="list-heading">Pages the AIs used most</h3>
              <ol className="ranked pages">
                {result.pages.map((page) => (
                  <li key={page.url}>
                    <span className="key">
                      <a href={page.url} target="_blank" rel="nofollow noopener noreferrer ugc">
                        {page.titled ? page.label : <Address text={page.label} />}
                      </a>
                      {page.titled && <Address className="key-domain" text={page.domain} />}
                    </span>
                    <span className="count">used in {answersTogether(page.count)}</span>
                  </li>
                ))}
              </ol>
              {result.pagesMore && <PagesMoreLine more={result.pagesMore} />}
            </>
          )}
          <p className="fine card-note">
            Counted from the pages listed under each answer below. A website counts every answer that used any of its pages, so it
            can have more answers than its most used page. A website can be used without its company being named.
          </p>
        </div>
      </div>

      <div className="card" id="answers">
        <h2>Read the answers</h2>
        <p className="muted">
          We asked {result.questions.length === 1 ? "this question" : `these ${result.questions.length} questions`}, written
          from your website without your name, the way a customer would ask. Each AI answered each question once. Open a
          question to read what each AI said; where it named you is marked.
        </p>
        <p className="fine">
          We show every answer exactly as the AI wrote it, mistakes included. AIs can make mistakes, also about other companies.
          The questions were drafted by AI from the text of the checked website.
        </p>
        {result.ownUsed.hits > 0 && (
          <p className="fine">
            &ldquo;Used your website&rdquo; means the AI opened a page of your website for this answer. It can do that and still
            recommend others, for example when other websites say more about the topic.
          </p>
        )}
        <AnswersList questions={result.answers} brandTerms={result.brandTerms} domain={view.domain} />
        {reportMail && (
          <p className="fine card-note">
            Something wrong or offensive on this page? <a href={reportMail}>Report this result</a>.
          </p>
        )}
      </div>

      <div className="share-row">
        <ShareButton label="Copy the link to this result" />
      </div>
      <p className="fine after-form">
        Measured on {measuredOn(view.finishedAt ?? view.createdAt)} with a fast, low-cost model of each AI: {result.modelsText},
        each with live web search. Paid versions of these apps can use larger models and answer differently.
        {!example && (
          <>
            {" "}
            Anyone who has the link, or who checks the same website within {CACHE_DAYS} days, sees this result. Results are deleted
            after {RESULT_KEEP_DAYS} days.
            {removeMail && (
              <>
                {" "}
                Want it removed sooner? <a href={removeMail}>Write to us with the link</a>.
              </>
            )}
          </>
        )}
      </p>

      {!example && badge && mentioned.total > 0 && (
        <ReadmeBadge badge={badge} host={readableHost(view.domain)} keepDays={RESULT_KEEP_DAYS} />
      )}

      {!example && (
        <div className="card">
          <h2>When to check again</h2>
          <p>
            Make the changes above first. AIs often find a new or changed page only after a few weeks. A new free check of this
            website is possible from {measuredOn(view.nextCheckFrom)}; put it in your calendar so you do not forget.
          </p>
          <p className="muted">{compareText(result)}</p>
          <div className="share-row tight">
            <ReminderButton
              id={view.id}
              domain={readableHost(view.domain)}
              from={view.nextCheckFrom}
              last={`${measuredOn(view.createdAt)}: ${reminderNumber(result)}`}
            />
          </div>
        </div>
      )}

      <section className="card end-check" aria-labelledby="end-check-title">
        <h2 id="end-check-title">{example ? "Check your website" : "Check another website"}</h2>
        <p className="muted">
          See how often ChatGPT, Claude, Gemini and Perplexity name your company when a customer asks. Free, no sign-up, one to two
          minutes.
        </p>
        <CheckForm />
      </section>
      <p className="fine after-form">
        Agencies: a paid plan to follow all your clients is coming. <Link href="/waitlist">Join the waitlist</Link>.
      </p>
    </>
  );
}
