import { createPostgresDb, createTestDb, migrate, setProcessDb, type Db } from "@/server/db/client";
import { ctxForUser, type Ctx } from "@/server/services/context";
import { seedFixture } from "./fixtures/seed";

let realPg: Db | null = null;

/**
 * Real PostgreSQL when TEST_DATABASE_URL is set (wiped and re-migrated per test),
 * otherwise an in-memory embedded PostgreSQL. The database name must contain
 * "test" so a production URL can never be wiped by mistake.
 */
async function blankDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return createTestDb();
  const name = new URL(url).pathname.slice(1);
  if (!/test/i.test(name)) throw new Error(`Refusing to wipe database "${name}": TEST_DATABASE_URL must name a database containing "test".`);
  realPg ??= createPostgresDb(url);
  await realPg.exec("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  await migrate(realPg);
  setProcessDb(realPg);
  return realPg;
}

export const usingRealPostgres = () => Boolean(process.env.TEST_DATABASE_URL);

/** A fresh database with migrations applied and, unless `empty`, the test fixture loaded. */
export async function freshDb(opts: { empty?: boolean } = {}): Promise<Db> {
  const d = await blankDb();
  if (!opts.empty) await seedFixture(d);
  return d;
}

export type FixtureUser = "usr_manager" | "usr_buyer" | "usr_finance" | "usr_admin" | "usr_b_admin";

export async function as(userId: FixtureUser | (string & {})): Promise<Ctx> {
  const c = await ctxForUser(userId);
  if (!c) throw new Error(`missing user ${userId}`);
  return c;
}
