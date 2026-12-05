import { db } from "@/server/db/client";
import { newId } from "@/shared/ids";
import type { Ctx } from "./context";

export interface NotificationRow {
  id: string;
  severity: "info" | "warning" | "critical" | "success";
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export function notify(orgId: string, n: { severity?: string; title: string; body?: string; link?: string; userId?: string }) {
  db().run(
    "INSERT INTO notifications (id, org_id, user_id, severity, title, body, link, created_at) VALUES (?,?,?,?,?,?,?,?)",
    [newId("ntf"), orgId, n.userId ?? null, n.severity ?? "info", n.title, n.body ?? "", n.link ?? null, new Date().toISOString()],
  );
}

export function listNotifications(ctx: Ctx, filter: "all" | "unread" = "all"): NotificationRow[] {
  return db().all<NotificationRow>(
    `SELECT id, severity, title, body, link, read_at, created_at FROM notifications
     WHERE org_id = ? AND (user_id IS NULL OR user_id = ?) ${filter === "unread" ? "AND read_at IS NULL" : ""}
     ORDER BY created_at DESC LIMIT 200`,
    [ctx.orgId, ctx.userId],
  );
}

export function unreadCount(ctx: Ctx): number {
  return db().get<{ c: number }>("SELECT COUNT(*) c FROM notifications WHERE org_id = ? AND (user_id IS NULL OR user_id = ?) AND read_at IS NULL", [ctx.orgId, ctx.userId])!.c;
}

export function markRead(ctx: Ctx, id: string | "all") {
  const now = new Date().toISOString();
  if (id === "all") db().run("UPDATE notifications SET read_at = ? WHERE org_id = ? AND read_at IS NULL", [now, ctx.orgId]);
  else db().run("UPDATE notifications SET read_at = ? WHERE org_id = ? AND id = ?", [now, ctx.orgId, id]);
}
