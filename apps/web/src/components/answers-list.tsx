"use client";
// Every answer of a check, one question at a time: what each AI said, where it named the company, and the pages it used.
// The text is Markdown, rendered without any raw HTML (answer-markdown.tsx).
import { type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { brandMatcher } from "@/lib/answer-text";
import { ordinal } from "@/lib/format";
import type { AnswerView, QuestionView } from "@/lib/view";
import { Address } from "./address";
import { AnswerMarkdown } from "./answer-markdown";

/** The badge of one answer. Used the website and did not name the company: one badge that says both, as one sentence. */
export function statusText(answer: Pick<AnswerView, "status" | "mentioned" | "cited" | "place">): string {
  if (answer.status !== "ok") return "No usable answer";
  if (!answer.mentioned) return answer.cited ? "Used your website, did not name you" : "Did not name you";
  return answer.place !== null ? `Named you as ${ordinal(answer.place)}` : "Named you";
}

/**
 * Ids of the sources of one answer, so "[n]" in the text can link to them. A number links only when exactly one source carries
 * it; a number on two sources stays text.
 */
export function sourceIds(prefix: string, answer: Pick<AnswerView, "sources">): { ids: string[]; refs: Map<number, string> } {
  const refs = new Map<number, string>();
  const shared = new Set<number>();
  const ids = answer.sources.map((source, i) => {
    const id = `${prefix}-s${i + 1}`;
    for (const ref of new Set(source.refs)) {
      if (refs.has(ref)) shared.add(ref);
      else refs.set(ref, id);
    }
    return id;
  });
  for (const ref of shared) refs.delete(ref);
  return { ids, refs };
}

/** Under an answer whose text has a number "[n]" without a link (round 8): why it has none. */
export const UNLINKED_NOTE = "Numbers without a link could not be matched to a source with certainty.";

/** True when the text numbers a source ("[2]") that no listed page can be matched to with certainty. */
export function hasUnlinkedRefs(text: string | null, refs: ReadonlyMap<number, string>): boolean {
  if (!text) return false;
  // Numbers inside code are no references
  const plain = text.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
  return [...plain.matchAll(/\[(\d{1,3})\]/g)].some((m) => !refs.has(Number(m[1])));
}

/** Pages listed under an answer before "Show all": the rest stays one click away. */
export const SOURCES_SHOWN = 12;

/**
 * Which pages of an answer are listed before "Show all": the first SOURCES_SHOWN. When none of them is a page of the own website
 * but a later one is, that page takes the last place, so the badge "Used your website" can be checked without a click.
 */
export function visibleSources(sources: readonly { own?: boolean }[], all: boolean): boolean[] {
  if (all || sources.length <= SOURCES_SHOWN) return sources.map(() => true);
  const shown = sources.map((_, i) => i < SOURCES_SHOWN);
  const firstOwn = sources.findIndex((source) => source.own === true);
  if (firstOwn >= SOURCES_SHOWN) {
    shown[SOURCES_SHOWN - 1] = false;
    shown[firstOwn] = true;
  }
  return shown;
}

function OneAnswer({ answer, matcher, prefix }: { answer: AnswerView; matcher: RegExp | null; prefix: string }) {
  const { ids, refs } = useMemo(() => sourceIds(prefix, answer), [prefix, answer]);
  const [all, setAll] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const visible = visibleSources(answer.sources, all);
  const unlinked = hasUnlinkedRefs(answer.text, refs);
  const hidden = visible.filter((v) => !v).length;

  // A reference "[n]" in the text to a page behind "Show all": open the list, then go to the page
  function onClick(event: MouseEvent<HTMLDivElement>) {
    const link = (event.target as HTMLElement).closest?.("a");
    const href = link?.getAttribute("href") ?? "";
    if (!href.startsWith("#")) return;
    const index = ids.indexOf(href.slice(1));
    if (index < 0 || visible[index]) return;
    event.preventDefault();
    setAll(true);
    setPending(href.slice(1));
  }
  useEffect(() => {
    if (!pending) return;
    window.location.hash = pending;
    setPending(null);
  }, [pending]);

  return (
    <details className="answer">
      <summary>
        <span className="answer-ai">
          {answer.label}
          {answer.run > 1 ? `, run ${answer.run}` : ""}
        </span>
        <span className={`answer-status ${answer.status !== "ok" ? "off" : answer.mentioned ? "yes" : "no"}`}>
          {statusText(answer)}
        </span>
        {answer.cited && answer.mentioned && <span className="answer-status read">Used your website</span>}
      </summary>
      <div className="answer-body" onClick={onClick}>
        {answer.text ? (
          <div className="answer-text break">
            <AnswerMarkdown text={answer.text} matcher={matcher} refs={refs} />
          </div>
        ) : (
          <p className="muted">This AI gave no usable answer to this question, so it was not counted.</p>
        )}
        {unlinked && <p className="fine">{UNLINKED_NOTE}</p>}
        {answer.providers.length > 0 && (
          <p className="fine">Other companies recommended in this answer: {answer.providers.join(" · ")}</p>
        )}
        {answer.sources.length > 0 && (
          <>
            <p className="answer-sources-title">Pages this AI used</p>
            <ul className="answer-sources">
              {answer.sources.map((source, i) => (
                <li key={source.url} id={ids[i]} className="break" hidden={!visible[i]}>
                  {source.refs.length > 0 && (
                    <>
                      <span className="source-refs">{source.refs.map((n) => `[${n}]`).join(" ")}</span>{" "}
                    </>
                  )}
                  <a href={source.url} target="_blank" rel="nofollow noopener noreferrer ugc">
                    {source.titled ? source.label : <Address text={source.label} />}
                  </a>
                  {source.titled && (
                    <>
                      {" "}
                      <Address className="muted" text={source.domain} />
                    </>
                  )}
                </li>
              ))}
            </ul>
            {hidden > 0 && (
              <button type="button" className="button-link sources-more" onClick={() => setAll(true)}>
                Show all {answer.sources.length} pages
              </button>
            )}
          </>
        )}
      </div>
    </details>
  );
}

export function AnswersList({ questions, brandTerms, domain }: { questions: QuestionView[]; brandTerms: string[]; domain: string }) {
  const matcher = useMemo(() => brandMatcher(brandTerms, domain), [brandTerms, domain]);
  const list = useRef<HTMLOListElement>(null);
  const [allOpen, setAllOpen] = useState(false);

  /** Opens (or closes) every question and every answer in it. */
  function toggleAll() {
    const open = !allOpen;
    for (const details of list.current?.querySelectorAll("details") ?? []) details.open = open;
    setAllOpen(open);
  }

  return (
    <>
      <div className="answers-tools">
        <button type="button" className="button-secondary" onClick={toggleAll} aria-expanded={allOpen}>
          {allOpen ? "Close all answers" : "Open all answers"}
        </button>
      </div>
      <ol className="qa-list" ref={list}>
        {questions.map((q, qi) => (
          <li key={q.question}>
            <details className="qa">
              <summary>
                <span className="qa-question break">{q.question}</span>
                <span className="qa-count">
                  {q.counted > 0 ? `named in ${q.named} of ${q.counted}` : "no usable answers"}
                </span>
              </summary>
              <div className="qa-answers">
                {q.answers.map((answer) => (
                  <OneAnswer
                    key={`${answer.engine}-${answer.run}`}
                    answer={answer}
                    matcher={matcher}
                    prefix={`q${qi + 1}-${answer.engine}-${answer.run}`}
                  />
                ))}
              </div>
            </details>
          </li>
        ))}
      </ol>
    </>
  );
}
