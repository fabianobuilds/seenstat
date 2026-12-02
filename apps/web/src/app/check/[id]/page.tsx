import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CheckView } from "@/components/check-view";
import { getCheck } from "@/lib/checks";
import { reportEmail } from "@/lib/operator";
import { siteUrl } from "@/lib/site";
import { toCheckView } from "@/lib/view";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ earlier?: string }> };

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  await connection();
  const { id } = await params;
  const row = await getCheck(id);
  if (!row) return { title: "Check not found", robots: { index: false, follow: false } };
  const view = toCheckView(row);
  const mentioned = view.result?.overall.mentioned;
  const description = mentioned
    ? view.result!.shareText
    : `How often do ChatGPT, Claude, Gemini and Perplexity name ${view.domain}?`;
  return {
    title: `AI visibility of ${view.domain}`,
    description,
    robots: { index: false, follow: false },
    openGraph: { title: `AI visibility of ${view.domain}`, description },
    twitter: { card: "summary_large_image", title: `AI visibility of ${view.domain}`, description },
  };
}

export default async function CheckPage({ params, searchParams }: Props) {
  await connection();
  const { id } = await params;
  const { earlier } = await searchParams;
  const row = await getCheck(id);
  if (!row) notFound();
  // ?earlier=1: the visitor entered a website that was checked recently and was sent to the stored result
  const email = reportEmail();
  const report = email ? { email, pageUrl: new URL(`/check/${row.id}`, siteUrl()).toString() } : null;
  return <CheckView initial={toCheckView(row)} reused={earlier === "1"} report={report} />;
}
