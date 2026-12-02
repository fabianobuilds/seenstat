// The fonts of the share images: Geist and Geist Mono as on the site, read from the Fontsource packages in node_modules
// (the image renderer reads WOFF, not the WOFF2 the site uses). next.config.ts traces these files into the server output.
import { readFile } from "node:fs/promises";
import path from "node:path";

type Weight = 400 | 600;
export interface OgFont {
  name: string;
  data: ArrayBuffer;
  weight: Weight;
  style: "normal";
}

const FILES: { name: string; pkg: string; file: string; weight: Weight }[] = [
  { name: "Geist", pkg: "@fontsource/geist", file: "geist-latin-400-normal.woff", weight: 400 },
  { name: "Geist", pkg: "@fontsource/geist", file: "geist-latin-600-normal.woff", weight: 600 },
  { name: "Geist Mono", pkg: "@fontsource/geist-mono", file: "geist-mono-latin-400-normal.woff", weight: 400 },
];

/** node_modules of the app, of the workspace root (npm hoists there), or of the app seen from the workspace root. */
function candidates(pkg: string, file: string): string[] {
  const cwd = process.cwd();
  return [
    path.join(cwd, "node_modules", pkg, "files", file),
    path.join(cwd, "..", "..", "node_modules", pkg, "files", file),
    path.join(cwd, "apps", "web", "node_modules", pkg, "files", file),
  ];
}

async function readFirst(paths: string[]): Promise<ArrayBuffer> {
  for (const file of paths) {
    try {
      const buffer = await readFile(/*turbopackIgnore: true*/ file);
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    } catch {
      // next candidate
    }
  }
  throw new Error(`font not found: ${path.basename(paths[0] ?? "")}`);
}

let cached: Promise<OgFont[]> | null = null;

export function ogFonts(): Promise<OgFont[]> {
  cached ??= Promise.all(
    FILES.map(async (f) => ({ name: f.name, data: await readFirst(candidates(f.pkg, f.file)), weight: f.weight, style: "normal" as const })),
  ).catch((error: unknown) => {
    cached = null;
    throw error;
  });
  return cached;
}
