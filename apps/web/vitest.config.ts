import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // Every test file gets its own in-memory PGlite; never a real database or a real AI call.
    env: { SEENSTAT_TEST: "1", DATABASE_URL: "", PGLITE_DIR: "memory" },
    testTimeout: 30_000,
  },
});
