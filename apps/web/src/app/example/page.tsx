import type { Metadata } from "next";
import { CheckView } from "@/components/check-view";
import { EXAMPLE_CHECK } from "@/lib/example";
import { exampleView } from "@/lib/example-view";

export const metadata: Metadata = {
  title: `Example: AI visibility of ${EXAMPLE_CHECK.domain}`,
  description: `A real free check of ${EXAMPLE_CHECK.domain}: every answer of ChatGPT, Claude, Gemini and Perplexity, counted and readable.`,
  robots: { index: false, follow: true },
};

/** A real free check, stored with the code: the same page as a result, marked as an example, without a database. */
export default function ExamplePage() {
  return <CheckView initial={exampleView()} example />;
}
