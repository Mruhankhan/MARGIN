import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SCHEMA_SQL, SCHEMA_VERSION } from "./schema";
import { seedDemo } from "./seed";

/**
 * Thin data-access wrapper over Node's built-in SQLite driver.
 * The rest of the app only uses `db()` helpers below, so swapping the driver
 * for Postgres later touches this file and the SQL dialect, not callers.
 */
type Params = Record<string, SQLInputValue> | SQLInputValue[];

export interface Db {
  raw: DatabaseSync;
  all<T>(sql: string, params?: Params): T[];
  get<T>(sql: string, params?: Params): T | undefined;
  run(sql: string, params?: Params): { changes: number };
  tx<T>(fn: () => T): T;
}

const globalForDb = globalThis as unknown as { __meridianDb?: Db };

function resolvePath(): string {
  const configured = process.env.MERIDIAN_DB_PATH;
  if (configured) return configured;
  // Serverless hosts such as Vercel only allow writes under the temp directory.
  // There the database is per instance and is re-seeded on every cold start.
  const dir = process.env.VERCEL ? os.tmpdir() : path.join(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, "meridian.db");
}

function bind(stmtParams?: Params): SQLInputValue[] | [Record<string, SQLInputValue>] {
  if (!stmtParams) return [];
  return Array.isArray(stmtParams) ? stmtParams : [stmtParams];
}

export function createDb(file: string): Db {
  const raw = new DatabaseSync(file);
  raw.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  raw.exec(SCHEMA_SQL);
  let depth = 0;
  const db: Db = {
    raw,
    all<T>(sql: string, params?: Params) {
      return raw.prepare(sql).all(...(bind(params) as SQLInputValue[])) as T[];
    },
    get<T>(sql: string, params?: Params) {
      return raw.prepare(sql).get(...(bind(params) as SQLInputValue[])) as T | undefined;
    },
    run(sql: string, params?: Params) {
      const r = raw.prepare(sql).run(...(bind(params) as SQLInputValue[]));
      return { changes: Number(r.changes) };
    },
    tx<T>(fn: () => T): T {
      // Nested calls join the outer transaction via savepoints.
      const name = `sp_${depth}`;
      raw.exec(depth === 0 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${name}`);
      depth++;
      try {
        const out = fn();
        depth--;
        raw.exec(depth === 0 ? "COMMIT" : `RELEASE ${name}`);
        return out;
      } catch (err) {
        depth--;
        raw.exec(depth === 0 ? "ROLLBACK" : `ROLLBACK TO ${name}`);
        throw err;
      }
    },
  };
  return db;
}

/** Process-wide database. Seeds the illustrative demo workspace on first use. */
export function db(): Db {
  if (!globalForDb.__meridianDb) {
    const instance = createDb(resolvePath());
    globalForDb.__meridianDb = instance;
    const seeded = instance.get<{ value: string }>("SELECT value FROM meta WHERE key = 'schema_version'");
    if (!seeded) {
      seedDemo(instance);
      instance.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)", [String(SCHEMA_VERSION)]);
    }
  }
  return globalForDb.__meridianDb;
}

/** Test helper: replace the process database with a fresh in-memory instance. */
export function createTestDb(seed = true): Db {
  const instance = createDb(":memory:");
  globalForDb.__meridianDb = instance;
  if (seed) {
    seedDemo(instance);
  }
  instance.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)", [String(SCHEMA_VERSION)]);
  return instance;
}

export { json } from "./json";
