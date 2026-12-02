import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteVerification } from "@/lib/seo";
import { LICENSE_URL, REPO_URL, siteUrl } from "@/lib/site";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./tokens.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: {
    default: "Seenstat: do AI assistants recommend your company?",
    template: "%s | Seenstat",
  },
  description:
    "Free check: see how often ChatGPT, Claude, Gemini and Perplexity name your company when a customer asks, and whom they recommend instead.",
  openGraph: { siteName: "Seenstat", type: "website" },
  twitter: { card: "summary_large_image", site: "@fabianobuilds" },
  verification: siteVerification(),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="container">
            <Link href="/" className="wordmark" aria-label="Seenstat home">
              seenstat
              <span className="cursor" aria-hidden="true" />
            </Link>
            <nav className="site-nav" aria-label="Main">
              <Link href="/#how">How it works</Link>
              <Link href="/#open-source">Open source</Link>
              <Link href="/waitlist">For agencies</Link>
              <a href={REPO_URL}>GitHub</a>
            </nav>
          </div>
        </header>
        <main>{children}</main>
        <footer className="site-footer">
          <div className="container">
            <span>Seenstat. Free and open source.</span>
            <span className="footer-links">
              <a href={REPO_URL}>GitHub</a>
              <a href={LICENSE_URL}>License</a>
              <Link href="/privacy">Privacy</Link>
              <Link href="/imprint">Imprint</Link>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
