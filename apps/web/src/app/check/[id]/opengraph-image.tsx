import { ImageResponse } from "next/og";
import { getCheck } from "@/lib/checks";
import { ENGINE_NAMES, ENGINES } from "@/lib/limits";
import { ogFonts } from "@/lib/og-fonts";
import { lines, oneLine } from "@/lib/og-text";
import { siteHost } from "@/lib/site";
import { colorTokens } from "@/lib/tokens";
import { toCheckView } from "@/lib/view";

export const alt = "AI visibility check by Seenstat";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [row, color, fonts] = await Promise.all([getCheck(id), colorTokens(), ogFonts()]);
  const view = row ? toCheckView(row) : null;
  const domain = view?.domain ?? "Unknown check";
  // The same verdict and counts as the page and its description, so the shared picture never says "Not named" and "named" at once
  const share = view?.result?.shareLines ?? null;
  const headline = share
    ? share.headline
    : view?.status === "failed"
      ? "the check could not finish"
      : "AI visibility check in progress";
  const detail = share?.detail ?? null;
  const domainSize = domain.length <= 18 ? 96 : domain.length <= 28 ? 72 : domain.length <= 40 ? 54 : 40;
  const headlineSize = headline.length <= 22 ? 56 : 46;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: color["color-bg"],
          color: color["color-fg"],
          fontFamily: "Geist",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 30, color: color["color-muted"] }}>
          <span style={{ fontFamily: "Geist Mono" }}>{siteHost()}</span>
          <span>{oneLine(view?.fake ? "Example data" : "AI visibility check")}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: domainSize, fontWeight: 600, lineHeight: 1.1, wordBreak: "break-all" }}>
            {domain}
          </div>
          <div style={{ display: "flex", flexDirection: "column", fontSize: headlineSize, fontWeight: 600, marginTop: 24, lineHeight: 1.15 }}>
            {lines(headline, 1056, headlineSize).map((line) => (
              <span key={line}>{line}</span>
            ))}
          </div>
          {detail && (
            <div style={{ display: "flex", fontSize: 34, marginTop: 14, color: color["color-muted"] }}>{oneLine(detail)}</div>
          )}
        </div>
        <div style={{ display: "flex", gap: 16 }}>
          {ENGINES.map((engine) => (
            <div
              key={engine}
              style={{
                display: "flex",
                fontSize: 28,
                padding: "10px 22px",
                border: `2px solid ${color["color-border"]}`,
                borderRadius: 12,
              }}
            >
              {oneLine(ENGINE_NAMES[engine])}
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}
