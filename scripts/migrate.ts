/**
 * Applies pending database migrations to DATABASE_URL.
 * Usage: npm run db:migrate   (runs before every production build, see vercel.json)
 */
import { createPostgresDb, migrate, pendingMigrations } from "../src/server/db/client";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    if (process.env.VERCEL || process.env.NODE_ENV === "production") {
      console.error("DATABASE_URL is not set. Set it before building; see docs/DEPLOYMENT.md.");
      process.exit(1);
    }
    console.log("DATABASE_URL is not set; the local development database migrates itself on first use. Nothing to do.");
    return;
  }
  const d = createPostgresDb(url);
  try {
    const before = await pendingMigrations(d);
    const applied = await migrate(d);
    console.log(applied.length ? `Applied migrations: ${applied.join(", ")}` : `Database is up to date (${before.length} pending before run).`);
  } finally {
    await d.close();
  }
}

main().catch((err) => {
  console.error(`Migration failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
