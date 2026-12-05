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
    const ok = pending.length === 0;
    return NextResponse.json({ status: ok ? "ok" : "migrations_pending", database: "ok", latencyMs: Date.now() - started }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
  } catch (err) {
    log.error("health check failed", err);
    return NextResponse.json({ status: "error", database: "unreachable" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
