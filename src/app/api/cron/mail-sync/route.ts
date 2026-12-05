import { NextResponse } from "next/server";
import { syncAllMailboxes } from "@/server/services/mail";
import { safeEqual } from "@/server/security/crypto";
import { log } from "@/server/log";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Scheduled reply sync (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`). */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const results = await syncAllMailboxes();
  const summary = { mailboxes: results.length, stored: results.reduce((a, r) => a + r.stored, 0), errors: results.filter((r) => r.error).length };
  log.info("mail sync finished", summary);
  return NextResponse.json(summary, { headers: { "cache-control": "no-store" } });
}
