/**
 * Deletes the local development database (embedded PostgreSQL in ./data/pglite).
 * It is recreated empty, with all migrations applied, the next time the app starts.
 * Usage: npm run db:reset   (stop the dev server first). Never touches DATABASE_URL.
 */
import fs from "node:fs";
import path from "node:path";

const dir = process.env.MARGIN_DEV_DB_DIR ?? path.join(process.cwd(), "data", "pglite");
if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true });
console.log(`Removed the local development database at ${dir}. It will be recreated empty on next start.`);
