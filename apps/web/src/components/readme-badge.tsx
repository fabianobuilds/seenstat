"use client";
import { useState } from "react";
import { BADGE_HEIGHT, BADGE_LABEL, readmeSnippet } from "@/lib/badge-svg";

/** Where the badge of a result lives, made on the server from the address of the site (page.tsx). */
export interface BadgeLinks {
  /** The badge as others embed it: https://seenstat.com/badge/<domain>.svg */
  image: string;
  /** Its stable link to the newest result: https://seenstat.com/badge/<domain> */
  link: string;
  /** The badge on this page: the same address on this site, marked with the check so a cached older badge is not shown. */
  preview: string;
}

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }
  return (
    <>
      <button type="button" className="button-secondary" onClick={copy}>
        Copy
      </button>
      <span className="fine" role="status" aria-live="polite">
        {state === "copied" ? "Copied." : state === "failed" ? "Copy failed. Select the text and copy it." : ""}
      </span>
    </>
  );
}

/** "Show it in your README": the badge and the Markdown snippet to copy, on the page of a finished check. */
export function ReadmeBadge({ badge, host, keepDays }: { badge: BadgeLinks; host: string; keepDays: number }) {
  const snippet = readmeSnippet(badge.image, badge.link);
  return (
    <section className="card readme-badge" aria-labelledby="readme-badge-title">
      <h2 id="readme-badge-title">Show it in your README</h2>
      <p className="muted">
        Put this badge in the README of your code or on your website. It shows how many AI answers named {host} in its newest
        check, the number its result page shows, and links to the newest result.
      </p>
      <p className="badge-preview">
        {/* An SVG of this site that changes with each check: no image optimisation needed */}
        <img src={badge.preview} alt={`${BADGE_LABEL} badge of ${host}`} height={BADGE_HEIGHT} />
      </p>
      <pre className="code-block snippet" aria-label="Markdown for your README">
        <code>{snippet}</code>
      </pre>
      <div className="share-row tight">
        <CopyButton text={snippet} />
      </div>
      <p className="fine">
        The number and the link follow the newest check of this website. Results are kept for {keepDays} days; after that the link leads to the free check.
      </p>
    </section>
  );
}
