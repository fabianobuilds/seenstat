// SQL migrations from apps/web/migrations/*.sql, applied in file name order by db.ts.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export interface Migration {
  id: string;
  statements: string[];
}

/**
 * Where the SQL files are: the app folder when started there, or the monorepo root (traced files on a host).
 * next.config.ts includes migrations/*.sql in the server output; the ignore hints keep the tracer from adding the whole project.
 */
async function migrationsDir(): Promise<string> {
  const candidates = [path.join(process.cwd(), "migrations"), path.join(process.cwd(), "apps", "web", "migrations")];
  for (const dir of candidates) {
    try {
      const files = await readdir(/*turbopackIgnore: true*/ dir);
      if (files.some((f) => f.endsWith(".sql"))) return dir;
    } catch {
      // try the next one
    }
  }
  throw new Error("SQL migrations not found");
}

/** Splits a file at semicolons that end a line. Statements made only of comments are dropped. */
export function splitStatements(sql: string): string[] {
  return sql
    .split(/;[ \t]*(?:\r?\n|$)/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.split(/\r?\n/).some((line) => line.trim() && !line.trim().startsWith("--")));
}

let cached: Migration[] | null = null;

export async function loadMigrations(): Promise<Migration[]> {
  if (cached) return cached;
  const dir = await migrationsDir();
  const files = (await readdir(/*turbopackIgnore: true*/ dir)).filter((f) => f.endsWith(".sql")).sort();
  const out: Migration[] = [];
  for (const file of files) {
    const full = path.join(/*turbopackIgnore: true*/ dir, file);
    out.push({ id: file.replace(/\.sql$/, ""), statements: splitStatements(await readFile(/*turbopackIgnore: true*/ full, "utf8")) });
  }
  cached = out;
  return out;
}
