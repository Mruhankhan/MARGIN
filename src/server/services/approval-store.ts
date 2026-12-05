import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import type { Permission } from "@/server/auth/rbac";
import { notifyPermission } from "./notifications";

export interface NewApproval {
  orgId: string;
  kind: "send_message" | "policy_exception" | "accept_offer" | "contract_execution" | "purchase_order" | "award" | "purchase_request";
  entityType: string;
  entityId: string;
  title: string;
  summary: string;
  amount: number | null;
  requiredPermission: Permission;
  /** A user id, or an agent name for agent-initiated requests. */
  requestedBy: string;
  /** The person whose action led to this approval. They can never decide it. */
  requesterUserId: string | null;
  payload?: Record<string, unknown>;
}

export async function createApproval(a: NewApproval): Promise<string> {
  const id = newId("apr");
  await db().run(
    `INSERT INTO approvals (id, org_id, kind, entity_type, entity_id, title, summary, amount, required_permission, requested_by, requester_user_id, payload, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, a.orgId, a.kind, a.entityType, a.entityId, a.title, a.summary, a.amount, a.requiredPermission, a.requestedBy, a.requesterUserId, json.str(a.payload ?? {}), new Date().toISOString()],
  );
  // Only the people who could decide it are told, never the requester.
  await notifyPermission(a.orgId, a.requiredPermission, { severity: "info", title: "Approval requested", body: a.title, link: `/app/approvals?focus=${id}` }, { exclude: a.requesterUserId });
  return id;
}

/** Close pending approvals that no longer apply (the situation changed). */
export async function supersedeApprovals(orgId: string, entityId: string, kind: string | null, userId: string, note: string) {
  await db().run(
    `UPDATE approvals SET status = 'superseded', decided_by = ?, decided_at = ?, decision_note = ? WHERE org_id = ? AND entity_id = ? AND status = 'pending' ${kind ? "AND kind = ?" : ""}`,
    kind ? [userId, new Date().toISOString(), note, orgId, entityId, kind] : [userId, new Date().toISOString(), note, orgId, entityId],
  );
}
