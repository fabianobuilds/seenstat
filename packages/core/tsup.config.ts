import { defineConfig } from "tsup";

// The workspace imports the TypeScript sources directly (exports point at src). dist is the publishable build.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node20",
  platform: "node",
  dts: true,
  clean: true,
  sourcemap: false,
});
