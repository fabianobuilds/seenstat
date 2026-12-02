// What search engines and AI assistants read about Seenstat itself: structured data, the sitemap and the site verification tags.
// No operator name here: the operator stands only in the imprint and the privacy notice, which are not indexed.
import type { Metadata } from "next";
import { REPO_URL, siteUrl } from "./site";

export const X_URL = "https://x.com/fabianobuilds";

/** The pages that may be indexed. Result pages, the example, the imprint and the privacy notice are noindex. */
export const INDEXED_PATHS = ["/", "/waitlist"] as const;

/** schema.org description of the app for search engines and AI assistants. PURE apart from the configured site address. */
export function structuredData(description: string): Record<string, unknown> {
  const url = siteUrl().toString();
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Seenstat",
    url,
    description,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, macOS, Linux, Windows",
    isAccessibleForFree: true,
    license: "https://www.gnu.org/licenses/agpl-3.0.html",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    sameAs: [REPO_URL, X_URL],
  };
}

/** The JSON for a <script type="application/ld+json">, with "<" escaped so no text in it can close the script. */
export function jsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** Verification tags for Google Search Console and Bing Webmaster Tools, from GOOGLE_SITE_VERIFICATION and BING_SITE_VERIFICATION. */
export function siteVerification(env: Record<string, string | undefined> = process.env): Metadata["verification"] {
  const google = env.GOOGLE_SITE_VERIFICATION?.trim();
  const bing = env.BING_SITE_VERIFICATION?.trim();
  const ok = (v: string | undefined): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{10,100}$/.test(v);
  return { ...(ok(google) ? { google } : {}), ...(ok(bing) ? { other: { "msvalidate.01": bing } } : {}) };
}
