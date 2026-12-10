import { z } from "zod";
import { db } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { ROLES, ROLE_KEYS, type RoleKey } from "@/server/auth/rbac";
import { randomToken, sha256 } from "@/server/security/crypto";
import { assertCan, ForbiddenError, NotFoundError, ValidationError, invalidInput, type Ctx } from "./context";
import { recordAudit } from "./audit";
import { notifyPermission } from "./notifications";

export const INVITATION_DAYS = 7;

export interface MemberRow {
  id: string;
  name: string;
  email: string;
  title: string | null;
  role: RoleKey;
  approval_limit: number;
  status: "active" | "suspended" | "removed";
  created_at: string;
  last_active_at: string | null;
  /** Whether a Google account has ever been linked to this membership. */
  signed_in: boolean;
}

export interface InvitationRow {
  id: string;
  email: string;
  role: RoleKey;
  approval_limit: number;
  title: string | null;
  invited_by_name: string;
  expires_at: string;
  created_at: string;
}

const email = z.string().trim().toLowerCase().email("Enter a valid email address").max(200);
const role = z.enum(ROLE_KEYS);
const limit = z.coerce.number().min(0, "Approval limits can't be negative").max(1_000_000_000_000);

export const InviteInput = z.object({
  email,
  role,
  approvalLimit: limit.default(0),
  title: z.string().trim().max(80).optional().transform((v) => v || null),
});

export const MemberUpdateInput = z.object({
  role,
  approvalLimit: limit,
  title: z.string().trim().max(80).optional().transform((v) => v || null),
});

export async function listMembers(ctx: Ctx, opts: { includeRemoved?: boolean } = {}): Promise<MemberRow[]> {
  return db().all<MemberRow>(
    `SELECT u.id, u.name, u.email, u.title, u.role, u.approval_limit, u.status, u.created_at,
       (u.account_id IS NOT NULL) AS signed_in,
       GREATEST(u.last_active_at, (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id)) AS last_active_at
     FROM users u WHERE u.org_id = ? ${opts.includeRemoved ? "" : "AND u.status <> 'removed'"} ORDER BY u.status, u.name`,
    [ctx.orgId],
  );
}

export async function listInvitations(ctx: Ctx): Promise<InvitationRow[]> {
  assertCan(ctx, "members.manage");
  return db().all<InvitationRow>(
    `SELECT i.id, i.email, i.role, i.approval_limit, i.title, u.name AS invited_by_name, i.expires_at, i.created_at
     FROM invitations i JOIN users u ON u.id = i.invited_by
     WHERE i.org_id = ? AND i.accepted_at IS NULL AND i.revoked_at IS NULL ORDER BY i.created_at DESC`,
    [ctx.orgId],
  );
}

async function activeAdminCount(orgId: string): Promise<number> {
  return (await db().get<{ c: number }>("SELECT COUNT(*) c FROM users WHERE org_id = ? AND role = 'admin' AND status = 'active'", [orgId]))!.c;
}

/**
 * Invites someone by email. Returns the one-time link: only its hash is stored, so the
 * link can be shown once (and emailed if a mailbox is connected), never recovered later.
 */
export async function inviteMember(ctx: Ctx, input: unknown): Promise<{ invitationId: string; token: string; expiresAt: string; replaced?: boolean }> {
  assertCan(ctx, "members.manage");
  const parsed = InviteInput.safeParse(input);
  if (!parsed.success) throw invalidInput(parsed.error);
  const v = parsed.data;
  const existing = await db().get<{ status: string }>("SELECT status FROM users WHERE org_id = ? AND lower(email) = ?", [ctx.orgId, v.email]);
  if (existing?.status === "active") throw new ValidationError(`${v.email} is already a member of this organization.`);
  if (existing?.status === "suspended") throw new ValidationError(`${v.email} is suspended. Reactivate them on the People page instead.`);
  const pending = (await db().get<{ c: number }>("SELECT COUNT(*) c FROM invitations WHERE org_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?", [ctx.orgId, new Date().toISOString()]))!.c;
  if (pending >= 100) throw new ValidationError("This organization has 100 open invitations. Revoke some before sending more.");
  const token = randomToken();
  const id = newId("inv");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITATION_DAYS * 86_400_000).toISOString();
  let replaced = 0;
  await db().tx(async () => {
    // A newer invitation replaces any open one for the same address; the earlier link stops working.
    replaced = (await db().run("UPDATE invitations SET revoked_at = ? WHERE org_id = ? AND lower(email) = ? AND accepted_at IS NULL AND revoked_at IS NULL", [now.toISOString(), ctx.orgId, v.email])).changes;
    await db().run(
      "INSERT INTO invitations (id, org_id, email, role, approval_limit, title, token_hash, invited_by, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [id, ctx.orgId, v.email, v.role, v.approvalLimit, v.title, sha256(token), ctx.userId, expiresAt, now.toISOString()],
    );
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "member.invited", entityType: "invitation", entityId: id, authorization: "permission:members.manage", result: "success", detail: { email: v.email, role: v.role, approvalLimit: v.approvalLimit } });
  });
  return { invitationId: id, token, expiresAt, replaced: replaced > 0 };
}

export async function revokeInvitation(ctx: Ctx, invitationId: string) {
  assertCan(ctx, "members.manage");
  const r = await db().run("UPDATE invitations SET revoked_at = ? WHERE org_id = ? AND id = ? AND accepted_at IS NULL AND revoked_at IS NULL", [new Date().toISOString(), ctx.orgId, invitationId]);
  if (!r.changes) throw new NotFoundError("Open invitation");
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "member.invitation_revoked", entityType: "invitation", entityId: invitationId, authorization: "permission:members.manage", result: "success" });
}

/** Issues a fresh link for an open invitation (the old link stops working). */
export async function renewInvitation(ctx: Ctx, invitationId: string) {
  assertCan(ctx, "members.manage");
  const inv = await db().get<{ email: string; role: string; approval_limit: number; title: string | null }>(
    "SELECT email, role, approval_limit, title FROM invitations WHERE org_id = ? AND id = ? AND accepted_at IS NULL AND revoked_at IS NULL",
    [ctx.orgId, invitationId],
  );
  if (!inv) throw new NotFoundError("Open invitation");
  return inviteMember(ctx, { email: inv.email, role: inv.role, approvalLimit: inv.approval_limit, title: inv.title ?? "" });
}

export type InvitationStatus = "valid" | "expired" | "revoked" | "accepted" | "invalid";

/** Public preview of an invitation link: who invited whom to what, without revealing anything for a bad token. */
export async function previewInvitation(token: string) {
  if (!token || token.length > 100) return { status: "invalid" as InvitationStatus };
  const row = await db().get<{ id: string; email: string; role: string; org_name: string; inviter: string; expires_at: string; accepted_at: string | null; revoked_at: string | null }>(
    `SELECT i.id, i.email, i.role, o.name AS org_name, u.name AS inviter, i.expires_at, i.accepted_at, i.revoked_at
     FROM invitations i JOIN organizations o ON o.id = i.org_id JOIN users u ON u.id = i.invited_by WHERE i.token_hash = ?`,
    [sha256(token)],
  );
  if (!row) return { status: "invalid" as InvitationStatus };
  const status: InvitationStatus = row.accepted_at ? "accepted" : row.revoked_at ? "revoked" : new Date(row.expires_at) < new Date() ? "expired" : "valid";
  return { status, email: row.email, roleName: ROLES[row.role]?.name ?? row.role, orgName: row.org_name, inviter: row.inviter, expiresAt: row.expires_at };
}

export class InvitationError extends Error {
  constructor(public code: "invitation_invalid" | "invitation_expired" | "invitation_used" | "invitation_email_mismatch" | "already_member", message: string) {
    super(message);
  }
}

/**
 * Accepts an invitation for a signed-in account. The account's verified Google email
 * must match the invited address, so a forwarded link is useless to anyone else.
 */
export async function acceptInvitation(token: string, account: { id: string; email: string; name: string }): Promise<{ userId: string; orgId: string }> {
  return db().tx(async () => {
    const inv = await db().get<{ id: string; org_id: string; email: string; role: string; approval_limit: number; title: string | null; invited_by: string; expires_at: string; accepted_at: string | null; revoked_at: string | null }>(
      "SELECT * FROM invitations WHERE token_hash = ? FOR UPDATE",
      [sha256(token)],
    );
    if (!inv) throw new InvitationError("invitation_invalid", "This invitation link is not valid.");
    if (inv.accepted_at || inv.revoked_at) throw new InvitationError("invitation_used", "This invitation has already been used or was withdrawn. Ask your administrator for a new one.");
    if (new Date(inv.expires_at) < new Date()) throw new InvitationError("invitation_expired", "This invitation has expired. Ask your administrator to send a new one.");
    if (inv.email.toLowerCase() !== account.email.toLowerCase()) {
      throw new InvitationError("invitation_email_mismatch", `This invitation was sent to ${inv.email}. Sign in with that Google account to accept it.`);
    }
    const now = new Date().toISOString();
    const existing = await db().get<{ id: string; status: string; account_id: string | null }>("SELECT id, status, account_id FROM users WHERE org_id = ? AND (account_id = ? OR lower(email) = lower(?)) FOR UPDATE", [inv.org_id, account.id, inv.email]);
    let userId: string;
    if (existing && existing.status !== "removed") throw new InvitationError("already_member", "You are already a member of this organization.");
    if (existing) {
      // A former member invited back: same record, so their history stays attached to them.
      userId = existing.id;
      await db().run("UPDATE users SET account_id = ?, name = ?, title = ?, role = ?, approval_limit = ?, status = 'active', invited_by = ?, status_changed_at = ? WHERE id = ?", [account.id, account.name, inv.title, inv.role, inv.approval_limit, inv.invited_by, now, userId]);
    } else {
      userId = newId("usr");
      await db().run(
        "INSERT INTO users (id, org_id, account_id, email, name, title, role, approval_limit, status, invited_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        [userId, inv.org_id, account.id, inv.email, account.name, inv.title, inv.role, inv.approval_limit, "active", inv.invited_by, now],
      );
    }
    await db().run("UPDATE invitations SET accepted_at = ?, accepted_by_account = ? WHERE id = ?", [now, account.id, inv.id]);
    await recordAudit({ orgId: inv.org_id, actor: { type: "system" }, action: "member.joined", entityType: "user", entityId: userId, authorization: `invitation ${inv.id} accepted by verified Google account ${account.email}`, result: "success", detail: { role: inv.role } });
    await notifyPermission(inv.org_id, "members.manage", { severity: "info", title: `${account.name} joined`, body: `${account.email} accepted the invitation as ${ROLES[inv.role]?.name ?? inv.role}.`, link: "/app/people" });
    return { userId, orgId: inv.org_id };
  });
}

async function loadMember(ctx: Ctx, userId: string) {
  const m = await db().get<{ id: string; name: string; role: string; approval_limit: number; status: string; title: string | null }>("SELECT id, name, role, approval_limit, status, title FROM users WHERE org_id = ? AND id = ?", [ctx.orgId, userId]);
  if (!m) throw new NotFoundError("Member");
  return m;
}

/** Changes another member's role, approval limit or title. Nobody can change their own. */
export async function updateMember(ctx: Ctx, userId: string, input: unknown) {
  assertCan(ctx, "members.manage");
  if (userId === ctx.userId) throw new ForbiddenError("You can't change your own role or approval limit. Ask another administrator.");
  const parsed = MemberUpdateInput.safeParse(input);
  if (!parsed.success) throw invalidInput(parsed.error);
  const v = parsed.data;
  await db().tx(async () => {
    await db().get("SELECT pg_advisory_xact_lock(hashtext(?))", [`members:${ctx.orgId}`]);
    const m = await loadMember(ctx, userId);
    if (m.status === "removed") throw new ValidationError("This person has been removed. Invite them again to restore access.");
    if (m.role === "admin" && v.role !== "admin" && m.status === "active" && (await activeAdminCount(ctx.orgId)) <= 1) {
      throw new ValidationError("This is the only active administrator. Make someone else an administrator first.");
    }
    await db().run("UPDATE users SET role = ?, approval_limit = ?, title = ? WHERE org_id = ? AND id = ?", [v.role, v.approvalLimit, v.title, ctx.orgId, userId]);
    await recordAudit({
      orgId: ctx.orgId, actor: { type: "user", ctx }, action: "member.updated", entityType: "user", entityId: userId, authorization: "permission:members.manage", result: "success",
      detail: { before: { role: m.role, approvalLimit: m.approval_limit, title: m.title }, after: { role: v.role, approvalLimit: v.approvalLimit, title: v.title } },
    });
    if (m.role !== v.role || m.approval_limit !== v.approvalLimit) {
      await db().run(
        "INSERT INTO notifications (id, org_id, user_id, severity, title, body, link, created_at) VALUES (?,?,?,?,?,?,?,?)",
        [newId("ntf"), ctx.orgId, userId, "info", "Your access changed", `${ctx.name} set your role to ${ROLES[v.role].name} with an approval limit of $${v.approvalLimit.toLocaleString("en-US")}.`, "/app/settings", new Date().toISOString()],
      );
    }
  });
}

/** Suspends, reactivates or removes another member. Their sessions lose access immediately. */
export async function setMemberStatus(ctx: Ctx, userId: string, status: "active" | "suspended" | "removed") {
  assertCan(ctx, "members.manage");
  if (userId === ctx.userId) throw new ForbiddenError("You can't suspend or remove yourself. Ask another administrator.");
  await db().tx(async () => {
    await db().get("SELECT pg_advisory_xact_lock(hashtext(?))", [`members:${ctx.orgId}`]);
    const m = await loadMember(ctx, userId);
    if (m.status === status) return;
    if (m.status === "removed" && status === "active") throw new ValidationError("Removed members rejoin by invitation.");
    if (status !== "active" && m.role === "admin" && m.status === "active" && (await activeAdminCount(ctx.orgId)) <= 1) {
      throw new ValidationError("This is the only active administrator and can't be suspended or removed.");
    }
    await db().run("UPDATE users SET status = ?, status_changed_at = ? WHERE org_id = ? AND id = ?", [status, new Date().toISOString(), ctx.orgId, userId]);
    if (status !== "active") await db().run("UPDATE sessions SET user_id = NULL, org_id = NULL WHERE user_id = ?", [userId]);
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: `member.${status === "active" ? "reactivated" : status}`, entityType: "user", entityId: userId, authorization: "permission:members.manage", result: "success", detail: { name: m.name, from: m.status } });
  });
}

/** What a member did: their audit trail within this organization. */
export async function memberActivity(ctx: Ctx, userId: string, limit = 100) {
  assertCan(ctx, "members.manage");
  await loadMember(ctx, userId);
  return db().all<{ id: string; action: string; entity_type: string | null; entity_id: string | null; result: string; created_at: string }>(
    "SELECT id, action, entity_type, entity_id, result, created_at FROM audit_events WHERE org_id = ? AND actor_type = 'user' AND actor_id = ? ORDER BY created_at DESC LIMIT ?",
    [ctx.orgId, userId, limit],
  );
}
