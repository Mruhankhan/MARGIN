/**
 * Recreate the demonstration database from the seed.
 * Usage: npm run db:reset   (stop the app server first)
 */
import fs from "node:fs";
import path from "node:path";
import { db } from "../src/server/db/client";

const file = process.env.MERIDIAN_DB_PATH ?? path.join(process.cwd(), "data", "meridian.db");
for (const f of [file, `${file}-wal`, `${file}-shm`]) {
  if (fs.existsSync(f)) fs.rmSync(f);
}
const d = db();
const orgs = d.get<{ n: number }>("SELECT count(*) AS n FROM organizations");
console.log(`Database recreated at ${file} with ${orgs?.n ?? 0} organizations.`);
