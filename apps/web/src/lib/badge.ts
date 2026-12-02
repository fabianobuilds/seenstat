// GET /badge/<domain>.svg without the framework around it, so it can be tested directly.
// Reads only: the newest finished check of the domain, and of it only the count its result page shows. Never asks an AI and
// never starts a check. An address that is no valid domain gets an empty 404; a database error gets the invitation.
import { readableHost } from "./address";
import { BADGE_LABEL, badgeColorsFrom, type BadgeCount, badgeSvg, badgeValue } from "./badge-svg";
import { queryOne } from "./db";
import { normalizeDomain } from "./domain";
import { engineMode, type Env } from "./env";
import { redact } from "./redact";
import { BADGE_CSP } from "./security-headers";
import { siteHost } from "./site";
import { colorTokens } from "./tokens";

export const BADGE_CACHE = "public, max-age=3600, s-maxage=3600";
/** After a database error the invitation is shown only briefly, so the count comes back soon. */
export const BADGE_CACHE_ON_ERROR = "public, max-age=60, s-maxage=60";

// Also set by next.config.ts (it overrides the headers of a route); set here too, so the route is safe on its own.
const COMMON_HEADERS = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": BADGE_CSP };

/** A host name and ".svg", as the file name of the route. The domain as the rest of the site writes it, or null. */
export function badgeDomain(file: unknown): string | null {
  if (typeof file !== "string") return null;
  const match = /^([A-Za-z0-9.-]{1,253})\.svg$/.exec(file);
  if (!match) return null;
  const normalized = normalizeDomain(match[1]);
  return normalized.ok ? normalized.domain : null;
}

/** A whole number written as JSON text, else null. */
function wholeNumber(text: string | null | undefined): number | null {
  if (typeof text !== "string" || !/^\d{1,9}$/.test(text)) return null;
  return Number(text);
}

/**
 * The newest finished check of exactly this domain with at least one usable answer, any market: its id and how many of its
 * answers named the website (the "Named in X of Y answers" of its result page). Results of the fake engine count only while the
 * fake engine is on, real ones only while it is off (as for reusing a check).
 */
export async function latestCount(domain: string, fake: boolean): Promise<(BadgeCount & { id: string }) | null> {
  const row = await queryOne<{ id: string; hits: string | null; total: string | null }>(
    `select id,
            result->'summary'->'overall'->'mentioned'->>'hits' as hits,
            result->'summary'->'overall'->'mentioned'->>'total' as total
       from checks
      where domain = $1 and status = 'done'
        and coalesce((input->>'fake')::boolean, false) = $2::boolean
        and coalesce((result->'summary'->'overall'->'mentioned'->>'total')::int, 0) > 0
      order by created_at desc
      limit 1`,
    [domain, fake],
  );
  if (!row) return null;
  const hits = wholeNumber(row.hits);
  const total = wholeNumber(row.total);
  if (hits === null || total === null || total <= 0 || hits > total) return null;
  return { id: row.id, hits, total };
}

/** A host name without ".svg": the stable link of a badge, /badge/<domain>. The domain as the rest of the site writes it, or null. */
export function badgeLinkDomain(file: unknown): string | null {
  if (typeof file !== "string" || !/^[A-Za-z0-9.-]{1,253}$/.test(file)) return null;
  // A file name (".svg" is the badge, ".png" and the like are no badge and no link) is no domain here.
  if (/\.(svg|png|jpe?g|gif|webp|ico|json|html?|txt|xml)$/i.test(file)) return null;
  const normalized = normalizeDomain(file);
  return normalized.ok ? normalized.domain : null;
}

/** How long the stable link may be cached: a new check should show up soon. */
export const BADGE_LINK_CACHE = "public, max-age=300, s-maxage=300";

/**
 * The stable link of a badge (/badge/<domain>): to the newest result of the domain, or to the home page when there is none
 * (results are deleted after some days, a README link should never die). Reads only, never starts a check.
 */
export async function badgeRedirect(
  file: unknown,
  deps: { env?: Env; load?: (domain: string, fake: boolean) => Promise<{ id: string } | null> } = {},
): Promise<Response> {
  const env = deps.env ?? process.env;
  const domain = badgeLinkDomain(file);
  if (!domain) return new Response(null, { status: 404, headers: { ...COMMON_HEADERS, "Cache-Control": BADGE_CACHE } });
  let id: string | null = null;
  try {
    id = (await (deps.load ?? latestCount)(domain, engineMode(env).kind === "fake"))?.id ?? null;
  } catch (error) {
    console.error(`[seenstat] badge link: reading the check failed: ${redact(error instanceof Error ? error.message : String(error), env)}`);
  }
  const location = id && /^[A-Za-z0-9_-]{6,40}$/.test(id) ? `/check/${id}` : "/";
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": BADGE_LINK_CACHE, "X-Content-Type-Options": "nosniff" } });
}

export interface BadgeDeps {
  env?: Env;
  load?: (domain: string, fake: boolean) => Promise<BadgeCount | null>;
}

export async function badgeResponse(file: unknown, deps: BadgeDeps = {}): Promise<Response> {
  const env = deps.env ?? process.env;
  const domain = badgeDomain(file);
  if (!domain) return new Response(null, { status: 404, headers: { ...COMMON_HEADERS, "Cache-Control": BADGE_CACHE } });

  let count: BadgeCount | null = null;
  let cache = BADGE_CACHE;
  try {
    count = await (deps.load ?? latestCount)(domain, engineMode(env).kind === "fake");
  } catch (error) {
    cache = BADGE_CACHE_ON_ERROR;
    console.error(`[seenstat] badge: reading the check failed: ${redact(error instanceof Error ? error.message : String(error), env)}`);
  }
  const colors = badgeColorsFrom(await colorTokens().catch(() => ({})));
  const value = badgeValue(count, siteHost());
  const svg = badgeSvg({ value, title: `${BADGE_LABEL} for ${readableHost(domain)}: ${value}`, muted: count === null, colors });
  return new Response(svg, {
    status: 200,
    headers: { ...COMMON_HEADERS, "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": cache },
  });
}
