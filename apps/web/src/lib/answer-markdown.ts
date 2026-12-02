// What the Markdown of an AI answer may become on the page, and the step that marks the counted name and links "[n]" to the
// source with that number. Used by components/answer-markdown.tsx with react-markdown and remark-gfm:
//   - raw HTML in an answer is dropped (skipHtml), never rendered,
//   - a link or image may only point to http(s) or to a source on the same page ("#…"); anything else (javascript:, data:,
//     relative paths) is removed, and the page shows links of the AI only as their text,
//   - images are shown as their text, never loaded.
import { highlight } from "./answer-text";

/** A node of the HTML syntax tree (hast) as far as this step needs it. */
export interface TreeNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: TreeNode[];
}

/** Keeps http(s) addresses and anchors on the page; everything else becomes "" (removed). */
export function safeUrl(url: string): string {
  const value = url.trim();
  if (/^#[A-Za-z0-9_-]{1,100}$/.test(value)) return value;
  if (/^https?:\/\/[^\s]+$/i.test(value)) return value;
  return "";
}

const REF = /\[(\d{1,3})\]/g;
const SKIP = new Set(["code", "pre"]);

/** Text with "[n]" turned into links to the source with that number, where the page has one. */
function withRefs(text: string, refs: ReadonlyMap<number, string>): TreeNode[] {
  if (refs.size === 0 || !text.includes("[")) return [{ type: "text", value: text }];
  const out: TreeNode[] = [];
  let last = 0;
  for (const match of text.matchAll(REF)) {
    const target = refs.get(Number(match[1]));
    if (!target) continue;
    const start = match.index ?? 0;
    if (start > last) out.push({ type: "text", value: text.slice(last, start) });
    out.push({
      type: "element",
      tagName: "a",
      properties: { href: `#${target}`, className: ["cite"] },
      children: [{ type: "text", value: match[0] }],
    });
    last = start + match[0].length;
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out;
}

/** Text with the counted name wrapped in <mark>. */
function withMarks(text: string, matcher: RegExp | null): TreeNode[] {
  return highlight(text, matcher).map((part) =>
    part.mark
      ? { type: "element", tagName: "mark", properties: {}, children: [{ type: "text", value: part.text }] }
      : { type: "text", value: part.text },
  );
}

function visit(node: TreeNode, matcher: RegExp | null, refs: ReadonlyMap<number, string>, inLink: boolean, inCode: boolean): void {
  if (!node.children) return;
  const out: TreeNode[] = [];
  for (const child of node.children) {
    if (child.type === "text" && typeof child.value === "string") {
      if (inCode) {
        out.push(child);
        continue;
      }
      // References only outside links (a link inside a link is not allowed), the name everywhere
      const pieces = inLink ? [child] : withRefs(child.value, refs);
      for (const piece of pieces) {
        if (piece.type === "text" && typeof piece.value === "string") out.push(...withMarks(piece.value, matcher));
        else out.push(piece);
      }
      continue;
    }
    if (child.type === "element") {
      visit(child, matcher, refs, inLink || child.tagName === "a", inCode || SKIP.has(child.tagName ?? ""));
    }
    out.push(child);
  }
  node.children = out;
}

/** All text inside a node. */
function textOf(node: TreeNode): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(textOf).join("");
}

const elements = (node: TreeNode | undefined, tag: string): TreeNode[] =>
  (node?.children ?? []).filter((child) => child.type === "element" && child.tagName === tag);

/** Gives every cell of a table body the text of its column heading (data-label), so a phone can show each row as a card. */
function labelTable(table: TreeNode): void {
  const head = elements(table, "thead")[0];
  const headings = elements(elements(head, "tr")[0], "th").map((th) => textOf(th).replace(/\s+/g, " ").trim().slice(0, 60));
  if (headings.length === 0) return;
  for (const body of elements(table, "tbody")) {
    for (const row of elements(body, "tr")) {
      elements(row, "td").forEach((cell, i) => {
        const label = headings[i];
        if (label) cell.properties = { ...(cell.properties ?? {}), dataLabel: label };
      });
    }
  }
}

function labelTables(node: TreeNode): void {
  for (const child of node.children ?? []) {
    if (child.type !== "element") continue;
    if (child.tagName === "table") labelTable(child);
    else labelTables(child);
  }
}

/**
 * A rehype step: marks the counted name and links "[n]" to the source with that number. `refs` maps a number to the id of
 * the source on the page. Also labels the cells of tables with their column heading (data-label) for small screens.
 */
export function marksAndRefs(options: { matcher: RegExp | null; refs: ReadonlyMap<number, string> }) {
  return () => (tree: TreeNode) => {
    visit(tree, options.matcher, options.refs, false, false);
    labelTables(tree);
  };
}
