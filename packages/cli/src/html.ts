// A self-contained HTML report: one file, inline CSS, system fonts, no scripts, no external requests. PURE.

import { countryName, ENGINE_NAMES, languageName, type Answer, type Engine, type Rate } from "@seenstat/core";
import { duration, kindsFor, percent, usd, type CliResult } from "./format";

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

/** Only http and https links survive; everything else is shown as text. */
function safeLink(url: string, label: string): string {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return escapeHtml(label);
    return `<a href="${escapeHtml(u.toString())}" rel="noopener noreferrer nofollow" target="_blank">${escapeHtml(label)}</a>`;
  } catch {
    return escapeHtml(label);
  }
}

function rangeBar(r: Rate): string {
  if (r.total === 0) return `<div class="bar empty" aria-hidden="true"></div>`;
  const [low, high] = r.ci95;
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  return `<div class="bar" role="img" aria-label="${escapeHtml(`${percent(r.share)}, 95% range ${percent(low)} to ${percent(high)}`)}"><span class="range" style="left:${pct(low)};width:${pct(Math.max(0, high - low))}"></span><span class="point" style="left:${pct(r.share)}"></span></div>`;
}

function rateText(r: Rate): string {
  if (r.total === 0) return "no answers to count";
  return `named in ${r.hits} of ${r.total} answers, 95% range ${percent(r.ci95[0])} to ${percent(r.ci95[1])}`;
}

function cell(answers: readonly Answer[]): string {
  const ok = answers.filter((a) => a.status === "ok");
  if (ok.length === 0) {
    const failed = answers.some((a) => a.status === "error" || a.status === "unclear");
    return `<td class="muted">${failed ? "failed" : "not sent"}</td>`;
  }
  const named = ok.filter((a) => a.mentioned).length;
  const cited = ok.filter((a) => a.cited).length;
  const text = ok.length === 1 ? (named ? "named" : cited ? "cited only" : "no") : `${named} of ${ok.length} named`;
  return `<td class="${named ? "yes" : cited ? "cited" : "no"}">${escapeHtml(text)}</td>`;
}

function answerBlock(a: Answer, label: string): string {
  const status = a.status === "ok" ? (a.mentioned ? "named" : a.cited ? "cited only" : "not named") : a.status;
  const meta = [label, a.status === "ok" && a.position !== null ? `position ${a.position}` : null, `run ${a.run}`, a.costUsd > 0 ? usd(a.costUsd) : null, a.durationMs > 0 ? duration(a.durationMs) : null]
    .filter((x): x is string => x !== null)
    .join(" · ");
  const body =
    a.status === "ok"
      ? `<div class="answer">${escapeHtml(a.text ?? "")}</div>${
          (a.providers?.length ? `<p class="small">Providers named: ${a.providers.map((p) => escapeHtml(p.domain ? `${p.name} (${p.domain})` : p.name)).join(", ")}</p>` : "") +
          (a.sources.length
            ? `<p class="small">Sources:</p><ul class="small sources">${a.sources.map((s) => `<li>${safeLink(s.url, s.title ? s.title : s.domain)}${s.title ? ` <span class="muted">${escapeHtml(s.domain)}</span>` : ""}</li>`).join("")}</ul>`
            : `<p class="small muted">No sources returned.</p>`)
        }`
      : `<p class="muted">${escapeHtml(a.error ?? "No answer.")}</p>`;
  return `<details><summary><span class="tag ${a.status === "ok" ? (a.mentioned ? "yes" : a.cited ? "cited" : "no") : "muted"}">${escapeHtml(status)}</span> ${escapeHtml(meta)}</summary>${body}</details>`;
}

export function renderHtml(result: CliResult): string {
  const { input, summary } = result;
  const kinds = kindsFor(input.questions, result.questionKinds);
  const kindTag = (i: number) => (kinds?.[i] ? ` <span class="muted small">(${kinds[i] === "specialty" ? "specialty" : "general"})</span>` : "");
  const labels = new Map<Engine, string>(summary.perEngine.map((e) => [e.engine, e.label]));
  const label = (e: Engine) => labels.get(e) ?? ENGINE_NAMES[e];
  const date = result.finishedAt.slice(0, 10);
  const elapsed = Date.parse(result.finishedAt) - Date.parse(result.startedAt);
  const ok = result.answers.filter((a) => a.status === "ok").length;

  const engineCards = summary.perEngine
    .map(
      (e) => `<div class="card"><h3>${escapeHtml(e.label)}</h3><p class="big">${e.mentioned.total ? percent(e.mentioned.share) : "n/a"}</p><p class="small">${escapeHtml(rateText(e.mentioned))}</p>${rangeBar(e.mentioned)}<p class="small muted">cited in ${e.cited.hits} of ${e.cited.total}${e.medianPosition !== null ? `, median position ${e.medianPosition}` : ""}</p></div>`,
    )
    .join("");

  const ranked = (items: ReadonlyArray<{ key: string; count: number; domain?: string }>, empty: string, withDomain = false) =>
    items.length === 0
      ? `<p class="muted">${escapeHtml(empty)}</p>`
      : `<ol>${items
          .slice(0, 10)
          .map((i) => `<li><span>${escapeHtml(i.key)}${withDomain && i.domain && i.domain !== i.key ? ` <span class="muted">${escapeHtml(i.domain)}</span>` : ""}</span><span class="muted">${i.count} answer${i.count === 1 ? "" : "s"}</span></li>`)
          .join("")}</ol>`;
  const byNames = summary.competitorMethod === "names";

  const matrix = `<table><thead><tr><th>Question</th>${input.engines.map((e) => `<th>${escapeHtml(ENGINE_NAMES[e])}</th>`).join("")}</tr></thead><tbody>${input.questions
    .map((q, i) => `<tr><td>${escapeHtml(q)}${kindTag(i)}</td>${input.engines.map((e) => cell(result.answers.filter((a) => a.question === q && a.engine === e))).join("")}</tr>`)
    .join("")}</tbody></table>`;

  const answers = input.questions
    .map((q, i) => `<section class="q"><h3>${i + 1}. ${escapeHtml(q)}${kindTag(i)}</h3>${result.answers.filter((a) => a.question === q).map((a) => answerBlock(a, label(a.engine))).join("")}</section>`)
    .join("");

  const notes = result.notes?.length ? `<section><h2>Notes</h2><ul>${result.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}</ul></section>` : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<link rel="icon" href="data:,">
<title>AI visibility of ${escapeHtml(input.domain)}</title>
<style>
:root{--bg:#fbfbfa;--fg:#1c1c1a;--muted:#6b6a66;--line:#e4e2dd;--card:#ffffff;--yes:#1f7a45;--yes-bg:#e5f3ea;--cited:#8a5a00;--cited-bg:#fbf0d9;--no-bg:#f1f0ed;--accent:#2b59c3}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--fg:#ecebe7;--muted:#a19f99;--line:#2f2e2b;--card:#1c1c1a;--yes:#6fd39a;--yes-bg:#173523;--cited:#f0c060;--cited-bg:#3a2e12;--no-bg:#252523;--accent:#8fb0ff}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
main{max-width:1040px;margin:0 auto;padding:32px 16px 64px}
h1{font-size:28px;line-height:1.2;margin:0 0 6px}
h2{font-size:19px;margin:40px 0 12px}
h3{font-size:15px;margin:0 0 6px}
a{color:var(--accent)}
.muted{color:var(--muted)}
.small{font-size:13px}
.big{font-size:32px;font-weight:650;margin:2px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
.card p{margin:4px 0}
.bar{position:relative;height:8px;border-radius:4px;background:var(--no-bg);margin:10px 0 8px}
.bar .range{position:absolute;top:0;bottom:0;background:var(--yes-bg);border-radius:4px}
.bar .point{position:absolute;top:-3px;width:3px;height:14px;margin-left:-1px;background:var(--yes);border-radius:2px}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}
ol{margin:0;padding-left:22px}
ol li{padding:3px 0}
ol li span:first-child{margin-right:8px;overflow-wrap:anywhere}
ol li>span:last-child{white-space:nowrap}
ul.sources{margin:4px 0 0;padding-left:20px}
ul.sources li{padding:2px 0;overflow-wrap:anywhere}
.scroll{overflow-x:auto;border:1px solid var(--line);border-radius:12px;background:var(--card)}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
tbody tr:last-child td{border-bottom:0}
tbody td:first-child{min-width:220px}
td.yes,.tag.yes{color:var(--yes);background:var(--yes-bg)}
td.cited,.tag.cited{color:var(--cited);background:var(--cited-bg)}
td.no,.tag.no{background:var(--no-bg)}
.tag{display:inline-block;font-size:12px;padding:1px 8px;border-radius:999px;margin-right:6px}
.tag.muted{background:var(--no-bg)}
details{border:1px solid var(--line);border-radius:10px;background:var(--card);margin:6px 0;padding:8px 12px}
summary{cursor:pointer;font-size:14px}
.answer{white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0;font-size:14px}
.q{margin-top:20px}
footer{margin-top:48px;font-size:13px;color:var(--muted)}
</style>
</head>
<body>
<main>
<h1>AI visibility of ${escapeHtml(input.domain)}</h1>
<p class="muted">${escapeHtml(`${date}, ${countryName(input.country)}, questions in ${languageName(input.language)}, ${input.tier} tier, ${input.questions.length} questions x ${input.engines.length} AIs x ${input.runs} run${input.runs === 1 ? "" : "s"}`)}</p>
<p class="muted small">${escapeHtml(`Counted as named: ${input.brandTerms.map((t) => `"${t}"`).join(", ") || "the domain only"}, or the domain ${input.domain} in the text.`)}</p>

<h2>How often each AI named ${escapeHtml(input.domain)}</h2>
<div class="grid">${engineCards}</div>
<p class="small">All AIs together: <strong>${escapeHtml(rateText(summary.overall.mentioned))}</strong>, cited as a source in ${summary.overall.cited.hits} of ${summary.overall.cited.total}.</p>

<div class="two">
<section><h2>${byNames ? "Recommended instead" : "Websites named instead"}</h2>${byNames ? ranked(summary.competitors, "No other providers named.", true) : ranked(summary.competitors, "No other providers named with a web address.")}</section>
<section><h2>Where the AIs read</h2>${ranked(summary.sources, "No sources returned.")}</section>
</div>

<h2>Per question</h2>
<div class="scroll">${matrix}</div>

${notes}

<h2>The answers</h2>
${answers}

<footer>
<p>${ok} of ${result.answers.length} answers counted. Cost ${escapeHtml(usd(result.costUsd))}, ${escapeHtml(duration(elapsed))}.</p>
<p>Method: each question goes to each AI through the OpenRouter API with web search. Named means the company name as a whole word or its own domain is in the answer text. Cited means an own page is among the sources. Position is the rank among provider domains in the text; platforms such as Google, Wikipedia, LinkedIn, Reddit and review sites do not count as providers. Recommended instead counts providers by name, read from each answer by one extra call to a small model; when that step is not available, it counts only providers written as a web address. AI answers vary from run to run, so every share comes with a 95% Wilson range.</p>
<p>Made with seenstat ${escapeHtml("0.1.0")}.</p>
</footer>
</main>
</body>
</html>
`;
}
