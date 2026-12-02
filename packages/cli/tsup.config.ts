import { defineConfig } from "tsup";

// One file with the core bundled in. The MCP SDK and zod stay regular dependencies.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node20",
  platform: "node",
  noExternal: ["@seenstat/core"],
  banner: { js: "#!/usr/bin/env node" },
  clean: true,
  sourcemap: false,
  dts: false,
});
