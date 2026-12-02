// The badge "AI answers | named in 14 of 16" for READMEs and other websites (GET /badge/<domain>.svg).
// Pure and safe for the browser: the route draws it, the result page builds the snippet with the same words.
//   - Only the public count of a finished check (as its result page shows it), or an invitation to check.
//   - Every text goes through escapeXml; colours must be hex values; no script, no style element, no external font or image.
//   - Monospace text with a fixed width per character (textLength), so the layout holds whatever font the viewer has.

export const BADGE_LABEL = "AI answers";

/** How many answers of the newest finished check named the website, of all its answers. */
export interface BadgeCount {
  hits: number;
  total: number;
}

export interface BadgeColors {
  bg: string;
  fg: string;
  accent: string;
  accentFg: string;
  border: string;
}

/** The look of the site (tokens.css): black and white, a thin grey line. */
export const DEFAULT_BADGE_COLORS: BadgeColors = {
  bg: "#0a0a0a",
  fg: "#f5f5f4",
  accent: "#f5f5f4",
  accentFg: "#0a0a0a",
  border: "#262626",
};

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** The badge colours from the colour tokens of tokens.css; anything that is not a hex colour keeps the default. */
export function badgeColorsFrom(tokens: Readonly<Record<string, string>>): BadgeColors {
  const pick = (name: string, fallback: string) => {
    const value = tokens[name]?.trim() ?? "";
    return HEX.test(value) ? value : fallback;
  };
  const d = DEFAULT_BADGE_COLORS;
  return {
    bg: pick("color-bg", d.bg),
    fg: pick("color-fg", d.fg),
    accent: pick("color-accent", d.accent),
    accentFg: pick("color-accent-fg", d.accentFg),
    border: pick("color-border", d.border),
  };
}

/** Characters XML 1.0 does not allow at all (control characters, lone surrogates, U+FFFE and U+FFFF). */
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]|[\ud800-\udfff]/gu;

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };

/** Text for an SVG element or attribute: characters XML does not allow are dropped, markup characters escaped. */
export function escapeXml(text: string): string {
  return text.replace(NOT_XML, "").replace(/[&<>"']/g, (c) => ENTITIES[c]!);
}

/** The right part of the badge: "named in 14 of 16", or "check on seenstat.com" without a finished check. */
export function badgeValue(count: BadgeCount | null, host: string): string {
  return count ? `named in ${count.hits} of ${count.total}` : `check on ${host}`;
}

export const BADGE_HEIGHT = 20;
const FONT_SIZE = 11;
/** Monospace fonts are 0.6 em wide per character (Geist Mono, SF Mono, Menlo, DejaVu Sans Mono); textLength holds it exactly. */
const CHAR_WIDTH = FONT_SIZE * 0.6;
const PADDING = 6;
const BASELINE = 14;
const FONT = "'Geist Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,'DejaVu Sans Mono','Liberation Mono',monospace";

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Widths of both parts and of their texts, in pixels. */
export function badgeLayout(value: string): { width: number; height: number; left: number; right: number; labelText: number; valueText: number } {
  const labelText = round1([...BADGE_LABEL].length * CHAR_WIDTH);
  const valueText = round1([...value].length * CHAR_WIDTH);
  const left = Math.ceil(labelText + 2 * PADDING);
  const right = Math.ceil(valueText + 2 * PADDING);
  return { width: left + right, height: BADGE_HEIGHT, left, right, labelText, valueText };
}

/**
 * The SVG of the badge. `muted`: the invitation without a count, drawn grey instead of white on the right. `title` is what a
 * screen reader says and what a pointer shows; it is escaped like every other text.
 */
export function badgeSvg(args: { value: string; title: string; muted: boolean; colors?: BadgeColors }): string {
  const value = escapeXml(args.value);
  const title = escapeXml(args.title);
  const label = escapeXml(BADGE_LABEL);
  const c = args.colors ?? DEFAULT_BADGE_COLORS;
  const { width, height, left, right, labelText, valueText } = badgeLayout(args.value);
  const rightBg = args.muted ? c.border : c.accent;
  const rightFg = args.muted ? c.fg : c.accentFg;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}">`,
    `<title>${title}</title>`,
    `<clipPath id="r"><rect width="${width}" height="${height}" rx="3" fill="#fff"/></clipPath>`,
    `<g clip-path="url(#r)">`,
    `<rect width="${left}" height="${height}" fill="${c.bg}"/>`,
    `<rect x="${left}" width="${right}" height="${height}" fill="${rightBg}"/>`,
    `</g>`,
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="2.5" fill="none" stroke="${c.border}"/>`,
    `<g font-family="${FONT}" font-size="${FONT_SIZE}" text-rendering="geometricPrecision">`,
    `<text x="${PADDING}" y="${BASELINE}" fill="${c.fg}" textLength="${labelText}" lengthAdjust="spacing">${label}</text>`,
    `<text x="${left + PADDING}" y="${BASELINE}" fill="${rightFg}" textLength="${valueText}" lengthAdjust="spacing">${value}</text>`,
    `</g>`,
    `</svg>`,
  ].join("");
}

/** The Markdown to copy into a README: the badge as an image that links to the result. */
export function readmeSnippet(imageUrl: string, linkUrl: string): string {
  return `[![${BADGE_LABEL}](${imageUrl})](${linkUrl})`;
}
