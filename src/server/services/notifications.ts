import { db } from "@/server/db/client";
import { newId } from "@/shared/ids";
import type { Ctx } from "./context";
import { ROLES, type Permission } from "@/server/auth/rbac";

export interface NotificationRow {
  id: string;
  severity: "info" | "warning" | "critical" | "success";
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export async function notify(orgId: string, n: { severity?: string; title: string; body?: string; link?: string; userId?: string }) {
  await db().run(
    "INSERT INTO notifications (id, org_id, user_id, severity, title, body, link, created_at) VALUES (?,?,?,?,?,?,?,?)",
    [newId("ntf"), orgId, n.userId ?? null, n.severity ?? "info", n.title, n.body ?? "", n.link ?? null, new Date().toISOString()],
  );
}

/**
 * Notifies each active member whose role holds `permission` (for example the people
 * who can decide an approval), optionally excluding someone (the requester).
 */
export async function notifyPermission(orgId: string, permission: Permission, n: { severity?: string; title: string; body?: string; link?: string }, opts: { exclude?: string | null } = {}) {
  const roles = Object.entries(ROLES).filter(([, r]) => r.permissions.includes(permission)).map(([k]) => k);
  const members = await db().all<{ id: string }>(
    `SELECT id FROM users WHERE org_id = ? AND status = 'active' AND role IN (${roles.map(() => "?").join(",") || "NULL"})`,
    [orgId, ...roles],
  );
  for (const m of members) if (m.id !== opts.exclude) await notify(orgId, { ...n, userId: m.id });
}

/** A notification's read time for this person: personal ones keep it on the row, organization-wide ones per person. */
const READ_AT = "CASE WHEN n.user_id IS NULL THEN COALESCE(r.read_at, n.read_at) ELSE n.read_at END";
const VISIBLE = "FROM notifications n LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = ? WHERE n.org_id = ? AND (n.user_id IS NULL OR n.user_id = ?)";

export async function listNotifications(ctx: Ctx, filter: "all" | "unread" = "all"): Promise<NotificationRow[]> {
  return db().all<NotificationRow>(
    `SELECT n.id, n.severity, n.title, n.body, n.link, ${READ_AT} AS read_at, n.created_at ${VISIBLE}
     ${filter === "unread" ? `AND ${READ_AT} IS NULL` : ""}
     ORDER BY n.created_at DESC LIMIT 200`,
    [ctx.userId, ctx.orgId, ctx.userId],
  );
}

export async function unreadCount(ctx: Ctx): Promise<number> {
  return Number((await db().get<{ c: number }>(`SELECT COUNT(*) c ${VISIBLE} AND ${READ_AT} IS NULL`, [ctx.userId, ctx.orgId, ctx.userId]))!.c);
}

export async function markRead(ctx: Ctx, id: string | "all") {
  const now = new Date().toISOString();
  if (id === "all") {
    await db().run("UPDATE notifications SET read_at = ? WHERE org_id = ? AND user_id = ? AND read_at IS NULL", [now, ctx.orgId, ctx.userId]);
    await db().run(
      `INSERT INTO notification_reads (notification_id, user_id, read_at)
       SELECT n.id, ?, ? FROM notifications n WHERE n.org_id = ? AND n.user_id IS NULL AND n.read_at IS NULL
       ON CONFLICT DO NOTHING`,
      [ctx.userId, now, ctx.orgId],
    );
    return;
  }
  await db().run("UPDATE notifications SET read_at = ? WHERE org_id = ? AND id = ? AND user_id = ?", [now, ctx.orgId, id, ctx.userId]);
  await db().run(
    `INSERT INTO notification_reads (notification_id, user_id, read_at)
     SELECT n.id, ?, ? FROM notifications n WHERE n.org_id = ? AND n.id = ? AND n.user_id IS NULL
     ON CONFLICT DO NOTHING`,
    [ctx.userId, now, ctx.orgId, id],
  );
}
