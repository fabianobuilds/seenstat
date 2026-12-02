// One AI answer as Markdown: tables as tables, nested emphasis and escapes as the answer meant them, the counted name marked,
// "[n]" linked to the source with that number. Safe by construction: no raw HTML, only http(s) and on page links, links of
// the AI shown as text, images as their text (lib/answer-markdown.ts).
import { type ComponentPropsWithoutRef, useMemo } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { marksAndRefs, safeUrl } from "@/lib/answer-markdown";

type Props<T extends keyof React.JSX.IntrinsicElements> = ComponentPropsWithoutRef<T> & { node?: unknown };

const heading = ({ children }: Props<"h3">) => <p className="answer-heading">{children}</p>;

const COMPONENTS: Components = {
  a: ({ href, children, className }: Props<"a">) =>
    typeof href === "string" && href.startsWith("#") ? (
      <a href={href} className={className ?? "cite"}>
        {children}
      </a>
    ) : (
      <span className="answer-link">{children}</span>
    ),
  img: ({ alt }: Props<"img">) => (alt ? <span className="answer-image">{alt}</span> : null),
  table: ({ children }: Props<"table">) => (
    <div className="table-scroll">
      <table>{children}</table>
    </div>
  ),
  h1: heading,
  h2: heading,
  h3: heading,
  h4: heading,
  h5: heading,
  h6: heading,
  input: ({ type, checked }: Props<"input">) => (type === "checkbox" ? <span aria-hidden="true">{checked ? "[x] " : "[ ] "}</span> : null),
};

export function AnswerMarkdown({ text, matcher, refs }: { text: string; matcher: RegExp | null; refs: ReadonlyMap<number, string> }) {
  const rehypePlugins = useMemo(() => [marksAndRefs({ matcher, refs })], [matcher, refs]);
  return (
    <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={rehypePlugins} components={COMPONENTS} skipHtml urlTransform={safeUrl}>
      {text}
    </Markdown>
  );
}
