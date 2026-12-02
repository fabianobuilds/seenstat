// Database: the same Postgres SQL on two drivers.
//   DATABASE_URL set: Neon over HTTP (@neondatabase/serverless).
//   otherwise PGlite (Postgres as WASM): locally in .data/pglite (PGLITE_DIR overrides, "memory" keeps nothing), in tests in memory.
// int8 comes back as a number in both drivers (an error beyond Number.MAX_SAFE_INTEGER instead of silent rounding).
// Migrations (migrations/*.sql) run in ONE transaction under an advisory lock and are repeatable.
// PGlite supports exactly one process. Nothing reads the database at build time: every page that does calls connection().

import { mkdir } from "node:fs/promises";
import path from "node:path";
import { isProductionDeployment, isTest, type Env } from "./env";
import { loadMigrations } from "./migrations";

export type Row = Record<string, unknown>;
export type Statement = [string, unknown[]];

interface Driver {
  query: (text: string, params?: unknown[]) => Promise<Row[]>;
  /** Several statements as ONE transaction, without round trips in between (all Neon over HTTP can do). Rows per statement. */
  transaction: (statements: Statement[]) => Promise<Row[][]>;
  close: () => Promise<void>;
}

const store = globalThis as unknown as { __seenstatDb?: Promise<Driver> };

const INT8 = 20;
const INT8_ARRAY = 1016;

function safeInteger(text: string): number {
  const value = Number(text);
  if (!Number.isSafeInteger(value)) throw new Error(`int8 ${text} is too large for JavaScript: read it as text`);
  return value;
}

async function neonDriver(url: string): Promise<Driver> {
  const { neon, types } = await import("@neondatabase/serverless");
  const arrayFromText = types.getTypeParser(INT8_ARRAY);
  const numbers = (value: unknown): unknown =>
    Array.isArray(value) ? value.map(numbers) : value === null ? null : safeInteger(String(value));
  const own: Record<number, (text: string) => unknown> = {
    [INT8]: safeInteger,
    [INT8_ARRAY]: (text) => numbers(arrayFromText(text)),
  };
  const parsers = {
    getTypeParser: (id: number, format?: "text" | "binary") => own[id] ?? types.getTypeParser(id, format),
  };
  const sql = neon(url);
  return {
    query: async (text, params = []) => (await sql.query(text, params, { types: parsers })) as Row[],
    // ReadCommitted: a statement after pg_advisory_xact_lock sees what other transactions committed while it waited.
    transaction: async (statements) =>
      (await sql.transaction(
        statements.map(([text, params]) => sql.query(text, params, { types: parsers })),
        { isolationLevel: "ReadCommitted" },
      )) as Row[][],
    close: async () => {},
  };
}

async function pgliteDriver(dir: string | null): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir) await mkdir(path.dirname(dir), { recursive: true });
  const options = { parsers: { [INT8]: safeInteger } };
  const db = dir ? new PGlite(dir, options) : new PGlite(options);
  await db.waitReady;
  return {
    query: async (text, params = []) => (await db.query<Row>(text, params)).rows,
    transaction: (statements) =>
      db.transaction(async (tx) => {
        const out: Row[][] = [];
        for (const [text, params] of statements) out.push((await tx.query<Row>(text, params)).rows);
        return out;
      }),
    // Let queued queries finish first: PGlite can hang when close() arrives while queries wait.
    close: async () => {
      await db.query("select 1").catch(() => {});
      await db.close();
    },
  };
}

function pgliteDir(env: Env): string | null {
  const value = env.PGLITE_DIR?.trim();
  if (value === "memory" || (!value && isTest(env))) return null;
  return value || path.join(process.cwd(), ".data", "pglite");
}

const MIGRATION_LOCK = 7_316_001;

async function migrate(driver: Driver): Promise<void> {
  const migrations = await loadMigrations();
  let missing = true;
  try {
    const applied = new Set((await driver.query("select id from schema_migrations")).map((row) => String(row.id)));
    missing = migrations.some((m) => !applied.has(m.id));
  } catch {
    missing = true;
  }
  if (!missing) return;
  await driver.transaction([
    ["select pg_advisory_xact_lock($1)", [MIGRATION_LOCK]],
    ["create table if not exists schema_migrations (id text primary key, applied_at timestamptz not null default now())", []],
    ...migrations.flatMap((m) => m.statements.map((s): Statement => [s, []])),
    ...migrations.map((m): Statement => ["insert into schema_migrations (id) values ($1) on conflict do nothing", [m.id]]),
  ]);
}

async function connect(env: Env): Promise<Driver> {
  const url = env.DATABASE_URL?.trim();
  const driver = url ? await neonDriver(url) : await pgliteDriver(pgliteDir(env));
  await migrate(driver);
  return driver;
}

function driver(): Promise<Driver> {
  const env = process.env;
  if (isTest(env) && env.DATABASE_URL?.trim()) {
    throw new Error("Guard: DATABASE_URL is set inside a test; tests only use PGlite");
  }
  if (!env.DATABASE_URL?.trim() && (env.VERCEL || isProductionDeployment(env))) {
    throw new Error("No database: DATABASE_URL is missing");
  }
  if (!store.__seenstatDb) {
    store.__seenstatDb = connect(env).catch((error) => {
      store.__seenstatDb = undefined;
      throw error;
    });
  }
  return store.__seenstatDb;
}

/** Rows of one statement. Values always as $1, $2, never in the text. */
export async function query<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await (await driver()).query(text, params)) as T[];
}

/** The first row or null. */
export async function queryOne<T = Row>(text: string, params: unknown[] = []): Promise<T | null> {
  return (await query<T>(text, params))[0] ?? null;
}

/** Statements as one transaction; if one fails, none applies. */
export async function transaction(statements: Statement[]): Promise<Row[][]> {
  return (await driver()).transaction(statements);
}

/** Closes the connection (tests, tools); the next call connects again. For PGlite in memory that means: empty. */
export async function closeDb(): Promise<void> {
  const open = store.__seenstatDb;
  store.__seenstatDb = undefined;
  if (open) await (await open).close();
}
