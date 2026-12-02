import Link from "next/link";
import { EXAMPLE_CHECK as ex, exampleTexts } from "@/lib/example";

/** The example check from lib/example.ts, with its date. Nothing invented: every line comes from that one place. */
export function ExampleTerminal() {
  const t = exampleTexts(ex);
  return (
    <figure className="terminal" aria-label={`${t.title} of ${ex.domain} on ${ex.date}`}>
      <figcaption className="terminal-bar">
        <span>{t.title}</span>
        <span className="muted">{`${ex.domain}, ${ex.date}`}</span>
      </figcaption>
      <div className="terminal-body">
        {t.kindNote && <p className="muted terminal-note">{t.kindNote}</p>}
        <p className="muted">{t.setup}</p>
        {ex.questions.length > 0 && (
          <ol className="terminal-questions">
            {ex.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
        )}
        <ul className="terminal-rows">
          {ex.rows.map((row) => (
            <li key={row.name}>
              <span>{row.name}</span>
              <span className="terminal-bar-track" aria-hidden="true">
                <span className="terminal-bar-fill" style={{ width: `${(row.hits / row.total) * 100}%` }} />
              </span>
              <span className="num">{`${row.hits} of ${row.total}`}</span>
            </li>
          ))}
        </ul>
        <p className="terminal-verdict">{t.verdict}</p>
        {t.general && <p>{t.general}</p>}
        <p className={t.general ? "muted" : undefined}>{t.named}</p>
        <p className="muted">{t.rank}</p>
        <p className="muted terminal-gap">{t.alsoTitle}</p>
        <p>{t.also}</p>
        <p className="muted terminal-gap">{t.cited}</p>
        <p className="muted">{t.cost}</p>
        <p className="terminal-link">
          <Link href="/example">{`See all ${ex.named.total} answers`}</Link>
        </p>
        <p className="muted terminal-command">
          <span className="terminal-command-label">For developers, the same kind of check in the terminal:</span>{" "}
          <code>{ex.command}</code>
        </p>
      </div>
    </figure>
  );
}
