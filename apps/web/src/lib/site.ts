// Public facts of the site, in one place.
export const REPO_URL = "https://github.com/fabianobuilds/seenstat";
export const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`;

export function siteUrl(): URL {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) return new URL(configured);
  if (process.env.VERCEL_URL) return new URL(`https://${process.env.VERCEL_URL}`);
  return new URL(`http://localhost:${process.env.PORT ?? "3000"}`);
}

/** The host of the site for the share images, e.g. "seenstat.com". */
export function siteHost(): string {
  return siteUrl().host.replace(/^www\./, "");
}
