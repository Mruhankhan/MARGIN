import { NextResponse } from "next/server";
import { db, pendingMigrations } from "@/server/db/client";
import { log } from "@/server/log";

export const dynamic = "force-dynamic";

/** Liveness and readiness: the database answers and every migration is applied. Reveals no configuration. */
export async function GET() {
  const started = Date.now();
  try {
    await db().get("SELECT 1");
    const pending = await pendingMigrations(db());
    // Required production settings. Names go to the log only; the response says just whether it's complete.
    const missing = process.env.NODE_ENV === "production" ? [
          ...["AUTH_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"].filter((k) => !process.env[k]?.trim()),
          ...(process.env.APP_URL?.trim() || process.env.VERCEL_PROJECT_PRODUCTION_URL ? [] : ["APP_URL"]),
        ] : [];
    if (missing.length) log.error("health check: required configuration missing", undefined, { missing });
    const status = pending.length ? "migrations_pending" : missing.length ? "config_incomplete" : "ok";
    return NextResponse.json({ status, database: "ok", latencyMs: Date.now() - started }, { status: status === "ok" ? 200 : 503, headers: { "cache-control": "no-store" } });
  } catch (err) {
    log.error("health check failed", err);
    return NextResponse.json({ status: "error", database: "unreachable" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
