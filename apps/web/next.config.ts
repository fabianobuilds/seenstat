import path from "node:path";
import type { NextConfig } from "next";
import { BADGE_SECURITY_HEADERS, SECURITY_HEADERS } from "./src/lib/security-headers";

const monorepoRoot = path.join(process.cwd(), "..", "..");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  // The measuring core is plain TypeScript inside the workspace.
  transpilePackages: ["@seenstat/core"],
  // PGlite (local database without DATABASE_URL) loads a WASM file from node_modules: do not bundle it.
  serverExternalPackages: ["@electric-sql/pglite"],
  turbopack: { root: monorepoRoot },
  outputFileTracingRoot: monorepoRoot,
  // Read at runtime: SQL migrations, the design tokens (the share images read their colours from tokens.css) and the Geist
  // font files of the share images (Fontsource, hoisted to the root node_modules of the workspace).
  outputFileTracingIncludes: {
    "/**": [
      "./migrations/*.sql",
      "./src/app/tokens.css",
      "../../node_modules/@fontsource/geist/files/geist-latin-{400,600}-normal.woff",
      "../../node_modules/@fontsource/geist-mono/files/geist-mono-latin-400-normal.woff",
    ],
  },
  async headers() {
    // The later entry wins for the same header: the badge gets its own strict policy instead of the one of the pages.
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/badge/:file", headers: BADGE_SECURITY_HEADERS },
    ];
  },
};

export default nextConfig;
