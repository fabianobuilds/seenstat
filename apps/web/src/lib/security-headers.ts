// Security headers of every page and route, set in next.config.ts.

/** Cloudflare Turnstile (the robot check of the forms) loads its script and its frame from here. */
const TURNSTILE = "https://challenges.cloudflare.com";

/**
 * Content Security Policy. Next.js renders small inline scripts, and React sets style attributes (bar widths), so both need
 * 'unsafe-inline'; scripts from anywhere else than this site and Turnstile are refused. The development server also needs eval.
 */
export function contentSecurityPolicy(dev = process.env.NODE_ENV === "development"): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} ${TURNSTILE}`,
    `frame-src ${TURNSTILE}`,
    `connect-src 'self' ${TURNSTILE}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

export const SECURITY_HEADERS: { key: string; value: string }[] = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy() },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "X-Frame-Options", value: "DENY" },
];

