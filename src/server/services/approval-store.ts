import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { notify } from "./notifications";

export interface NewApproval {
  orgId: string;
  kind: "send_message" | "policy_exception" | "accept_offer" | "contract_execution" | "purchase_order" | "award";
  entityType: string;
  entityId: string;
  title: string;
  summary: string;
  amount: number | null;
  requiredPermission: string;
  /** A user id, or an agent name for agent-initiated requests. */
  requestedBy: string;
  payload?: Record<string, unknown>;
}

export function createApproval(a: NewApproval): string {
  const id = newId("apr");
  db().run(
    `INSERT INTO approvals (id, org_id, kind, entity_type, entity_id, title, summary, amount, required_permission, requested_by, payload, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, a.orgId, a.kind, a.entityType, a.entityId, a.title, a.summary, a.amount, a.requiredPermission, a.requestedBy, json.str(a.payload ?? {}), new Date().toISOString()],
  );
  notify(a.orgId, { severity: "info", title: "Approval requested", body: a.title, link: `/app/approvals?focus=${id}` });
  return id;
}

/** Close pending approvals that no longer apply (the situation changed). */
export function supersedeApprovals(orgId: string, entityId: string, kind: string | null, userId: string, note: string) {
  db().run(
    `UPDATE approvals SET status = 'superseded', decided_by = ?, decided_at = ?, decision_note = ? WHERE org_id = ? AND entity_id = ? AND status = 'pending' ${kind ? "AND kind = ?" : ""}`,
    kind ? [userId, new Date().toISOString(), note, orgId, entityId, kind] : [userId, new Date().toISOString(), note, orgId, entityId],
  );
}
