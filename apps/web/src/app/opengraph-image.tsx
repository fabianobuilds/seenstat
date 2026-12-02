import { ImageResponse } from "next/og";
import { EXAMPLE_CHECK as ex, exampleTexts } from "@/lib/example";
import { ogFonts } from "@/lib/og-fonts";
import { lines, OG_TEXT_WIDTH, oneLine } from "@/lib/og-text";
import { siteHost } from "@/lib/site";
import { colorTokens } from "@/lib/tokens";

// Share image of the home page: the question and the example check of the home page (lib/example.ts, one source).
// Every text is set line by line with non-breaking spaces (lib/og-text.ts): the renderer would otherwise leave uneven gaps.
export const alt = `Seenstat: do AI assistants recommend your company? Example check of ${ex.domain}.`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const [color, fonts] = await Promise.all([colorTokens(), ogFonts()]);
  const t = exampleTexts(ex);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          gap: 56,
          padding: 64,
          background: color["color-bg"],
          color: color["color-fg"],
          fontFamily: "Geist",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 520 }}>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 600 }}>seenstat</div>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 60, fontWeight: 600, lineHeight: 1.08, letterSpacing: -1.5 }}>
            {/* Broken by hand: the width estimate is made for running text, not for this large heading */}
            {["Do AI assistants", "recommend your", "company?"].map(oneLine).map((line) => (
              <div key={line} style={{ display: "flex" }}>
                {line}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 26, color: color["color-muted"] }}>
            {lines("Free check with ChatGPT, Claude, Gemini and Perplexity", 520, 26).map((line) => (
              <div key={line} style={{ display: "flex" }}>
                {line}
              </div>
            ))}
            <div style={{ display: "flex", fontFamily: "Geist Mono", fontSize: 24, marginTop: 6 }}>{siteHost()}</div>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            background: color["color-surface"],
            border: `2px solid ${color["color-border"]}`,
            borderRadius: 18,
            fontSize: 24,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "16px 26px",
              borderBottom: `2px solid ${color["color-border"]}`,
              fontSize: 19,
              color: color["color-muted"],
            }}
          >
            <span>{oneLine(t.title)}</span>
            <span>{oneLine(`${ex.domain}, ${ex.date}`)}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", padding: "20px 26px", gap: 10 }}>
            {ex.rows.map((row) => (
              <div key={row.name} style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <div style={{ display: "flex", width: 140 }}>{oneLine(row.name)}</div>
                <div style={{ display: "flex", flex: 1, height: 12, borderRadius: 4, background: color["color-bar-track"] }}>
                  <div
                    style={{
                      display: "flex",
                      width: `${(row.hits / row.total) * 100}%`,
                      height: 12,
                      borderRadius: 4,
                      background: color["color-bar"],
                    }}
                  />
                </div>
                <div style={{ display: "flex", width: 90, justifyContent: "flex-end", fontFamily: "Geist Mono" }}>
                  {oneLine(`${row.hits} of ${row.total}`)}
                </div>
              </div>
            ))}
            {/* Round 8: only what fits the card at 1200 x 630 with room to spare (test/round8.test.ts checks it): the rating, the
                count it comes from, all answers and the rank. "Also recommended" is on the page; the rank names who is ahead. */}
            <div style={{ display: "flex", marginTop: 6, fontSize: 34, fontWeight: 600 }}>{oneLine(t.verdictShort)}</div>
            {t.generalShort && <div style={{ display: "flex", fontSize: 23 }}>{oneLine(t.generalShort)}</div>}
            <div style={{ display: "flex", fontSize: 21, color: color["color-muted"] }}>{oneLine(t.namedShort)}</div>
            <div style={{ display: "flex", flexDirection: "column", color: color["color-muted"], fontSize: 21 }}>
              {lines(t.rank, OG_TEXT_WIDTH, 21).map((line) => (
                <div key={line} style={{ display: "flex" }}>
                  {line}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}
