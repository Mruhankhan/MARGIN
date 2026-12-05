import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { MIGRATIONS } from "./migrations";

/**
 * Data access for the whole app. Services only use `db()` and the methods
 * below, so the SQL stays in the services and the driver stays here.
 *
 * - Production: PostgreSQL through `pg` (DATABASE_URL is required).
 * - Local development without DATABASE_URL: an embedded PostgreSQL (PGlite) in ./data/pglite.
 * - Tests: a fresh in-memory PGlite per test (see createTestDb).
 *
 * Queries use `?` placeholders; they are rewritten to `$1, $2, ...` here.
 * Transactions are bound to the async call chain, so code inside `tx()` uses
 * the transaction's connection without passing it around.
 */
export type Param = string | number | boolean | null | undefined | Uint8Array;
export type Params = readonly Param[];

export interface Db {
  readonly kind: "postgres" | "pglite";
  all<T>(sql: string, params?: Params): Promise<T[]>;
  get<T>(sql: string, params?: Params): Promise<T | undefined>;
  run(sql: string, params?: Params): Promise<{ changes: number }>;
  /** Runs fn in a transaction. Nested calls become savepoints. */
  tx<T>(fn: () => Promise<T>): Promise<T>;
  /** Multi-statement SQL without parameters (migrations). */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

interface Conn {
  query(sql: string, params: unknown[]): Promise<{ rows: unknown[]; rowCount: number }>;
  exec(sql: string): Promise<void>;
}

interface Driver extends Conn {
  kind: Db["kind"];
  /** Runs fn on one dedicated connection inside BEGIN/COMMIT. */
  transaction<T>(fn: (conn: Conn) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Rewrites `?` placeholders to `$n`, leaving quoted strings and identifiers alone. */
export function toPositional(sql: string): string {
  let out = "";
  let n = 0;
  let quote: string | null = null;
  for (const c of sql) {
    if (quote) {
      if (c === quote) quote = null;
      out += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      out += c;
    } else if (c === "?") {
      out += `$${++n}`;
    } else {
      out += c;
    }
  }
  return out;
}

function normalize(params: Params | undefined): unknown[] {
  return (params ?? []).map((p) => (p === undefined ? null : typeof p === "boolean" ? (p ? 1 : 0) : p));
}

const toIso = (v: string) => new Date(v).toISOString();
/** Type parsers shared by both drivers: numbers as JS numbers, timestamps as ISO strings, dates as YYYY-MM-DD. */
export const TYPE_PARSERS: Record<number, (v: string) => unknown> = {
  20: (v) => Number(v), // int8, e.g. count(*)
  1700: (v) => Number(v), // numeric
  1184: toIso, // timestamptz
  1114: (v) => toIso(`${v.replace(" ", "T")}Z`), // timestamp
  1082: (v) => v, // date
};

interface TxState {
  conn: Conn;
  depth: number;
}

function createDb(driver: Driver): Db {
  const als = new AsyncLocalStorage<TxState>();
  const conn = (): Conn => als.getStore()?.conn ?? driver;
  const query = (sql: string, params?: Params) => conn().query(toPositional(sql), normalize(params));
  return {
    kind: driver.kind,
    async all<T>(sql: string, params?: Params) {
      return (await query(sql, params)).rows as T[];
    },
    async get<T>(sql: string, params?: Params) {
      return (await query(sql, params)).rows[0] as T | undefined;
    },
    async run(sql: string, params?: Params) {
      return { changes: (await query(sql, params)).rowCount };
    },
    async tx<T>(fn: () => Promise<T>): Promise<T> {
      const state = als.getStore();
      if (state) {
        const name = `sp_${state.depth}`;
        await state.conn.exec(`SAVEPOINT ${name}`);
        try {
          const out = await als.run({ conn: state.conn, depth: state.depth + 1 }, fn);
          await state.conn.exec(`RELEASE SAVEPOINT ${name}`);
          return out;
        } catch (err) {
          await state.conn.exec(`ROLLBACK TO SAVEPOINT ${name}`);
          throw err;
        }
      }
      return driver.transaction((c) => als.run({ conn: c, depth: 1 }, fn));
    },
    exec: (sql) => conn().exec(sql),
    close: () => driver.close(),
  };
}

// ---------------------------------------------------------------- Drivers

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }> };

async function pgDriver(url: string): Promise<Driver> {
  const pg = (await import("pg")).default;
  const pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: Number(process.env.DATABASE_STATEMENT_TIMEOUT_MS ?? 15_000),
    types: { getTypeParser: ((oid: number, format?: "text" | "binary") => TYPE_PARSERS[oid] ?? pg.types.getTypeParser(oid, format)) as typeof pg.types.getTypeParser },
  });
  pool.on("error", (err) => console.error(JSON.stringify({ level: "error", msg: "postgres pool error", error: err.message })));
  const wrap = (c: Queryable): Conn => ({
    async query(sql, params) {
      const r = await c.query(sql, params);
      return { rows: r.rows, rowCount: r.rowCount ?? 0 };
    },
    async exec(sql) {
      await c.query(sql);
    },
  });
  const base = wrap(pool as unknown as Queryable);
  return {
    kind: "postgres",
    ...base,
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const out = await fn(wrap(client as unknown as Queryable));
        await client.query("COMMIT");
        return out;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

type PgliteConn = { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>; exec: (sql: string) => Promise<unknown> };

async function pgliteDriver(dataDir?: string): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = await PGlite.create(dataDir, { parsers: TYPE_PARSERS });
  const wrap = (c: PgliteConn): Conn => ({
    async query(sql, params) {
      const r = await c.query(sql, params);
      return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
    },
    async exec(sql) {
      await c.exec(sql);
    },
  });
  return {
    kind: "pglite",
    ...wrap(pg as unknown as PgliteConn),
    // PGlite has one connection; transaction() holds it exclusively until fn settles.
    transaction: (fn) => pg.transaction((t) => fn(wrap(t as unknown as PgliteConn))),
    close: () => pg.close(),
  };
}

/** A Db whose driver is created on first use (drivers are async to construct). */
function lazyDb(kind: Db["kind"], make: () => Promise<Driver>, afterConnect?: (d: Db) => Promise<void>): Db {
  let ready: Promise<Db> | null = null;
  const get = (): Promise<Db> => {
    if (!ready) {
      const p = make().then(async (driver) => {
        const d = createDb(driver);
        if (afterConnect) await afterConnect(d);
        return d;
      });
      // A failed connection is not cached, so the next request retries.
      p.catch(() => {
        if (ready === p) ready = null;
      });
      ready = p;
    }
    return ready;
  };
  return {
    kind,
    all: async (sql, params) => (await get()).all(sql, params),
    get: async (sql, params) => (await get()).get(sql, params),
    run: async (sql, params) => (await get()).run(sql, params),
    tx: async (fn) => (await get()).tx(fn),
    exec: async (sql) => (await get()).exec(sql),
    close: async () => (ready ? (await ready).close() : undefined),
  };
}

// ---------------------------------------------------------------- Migrations

const MIGRATION_LOCK = 72_727_401;

/** Applies pending migrations in order, each in its own transaction, under an advisory lock. */
export async function migrate(d: Db): Promise<string[]> {
  await d.exec("CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL)");
  const applied: string[] = [];
  for (const m of MIGRATIONS) {
    const did = await d.tx(async () => {
      await d.get("SELECT pg_advisory_xact_lock(?)", [MIGRATION_LOCK]);
      if (await d.get("SELECT 1 FROM schema_migrations WHERE id = ?", [m.id])) return false;
      await d.exec(m.sql);
      await d.run("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)", [m.id, new Date().toISOString()]);
      return true;
    });
    if (did) applied.push(m.id);
  }
  return applied;
}

export async function pendingMigrations(d: Db): Promise<string[]> {
  const exists = await d.get<{ t: string | null }>("SELECT to_regclass('schema_migrations')::text AS t");
  if (!exists?.t) return MIGRATIONS.map((m) => m.id);
  const done = new Set((await d.all<{ id: string }>("SELECT id FROM schema_migrations")).map((r) => r.id));
  return MIGRATIONS.filter((m) => !done.has(m.id)).map((m) => m.id);
}

// ---------------------------------------------------------------- Process-wide instance

const globalForDb = globalThis as unknown as { __marginDb?: Db };

export class DatabaseNotConfiguredError extends Error {
  constructor() {
    super("DATABASE_URL is not set. Margin needs a PostgreSQL database in production; see docs/DEPLOYMENT.md.");
  }
}

export function createPostgresDb(url: string): Db {
  return lazyDb("postgres", () => pgDriver(url));
}

function createDefaultDb(): Db {
  const url = process.env.DATABASE_URL;
  if (url) return createPostgresDb(url);
  if (process.env.NODE_ENV === "production") {
    // Never fall back to a local file in production: on serverless hosts it would be lost and split per instance.
    const fail = async (): Promise<never> => {
      throw new DatabaseNotConfiguredError();
    };
    return { kind: "postgres", all: fail, get: fail, run: fail, tx: fail, exec: fail, close: async () => undefined };
  }
  // Local development only: embedded PostgreSQL, migrated automatically.
  const dir = process.env.MARGIN_DEV_DB_DIR ?? path.join(process.cwd(), "data", "pglite");
  return lazyDb("pglite", () => pgliteDriver(dir), async (d) => {
    await migrate(d);
  });
}

export function db(): Db {
  globalForDb.__marginDb ??= createDefaultDb();
  return globalForDb.__marginDb;
}

/** Tests: a fresh, migrated in-memory PostgreSQL that replaces the process database. */
export async function createTestDb(): Promise<Db> {
  const d = createDb(await pgliteDriver());
  await migrate(d);
  globalForDb.__marginDb = d;
  return d;
}

/** Tests against a real server: make an existing Db the process database. */
export function setProcessDb(d: Db) {
  globalForDb.__marginDb = d;
}

export { json } from "./json";
