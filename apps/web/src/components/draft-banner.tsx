import { legalReviewed } from "@/lib/env";

/** Shown on the legal pages until LEGAL_REVIEWED=yes (read at build time: the pages are static). */
export function DraftBanner() {
  if (legalReviewed()) return null;
  return (
    <p className="draft-banner" role="note">
      Draft. This page has not been reviewed yet and is not final.
    </p>
  );
}
