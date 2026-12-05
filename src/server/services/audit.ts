import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import type { Ctx } from "./context";

export type ActorRef = { type: "user"; ctx: Ctx } | { type: "agent"; agent: string } | { type: "system" };

export interface AuditInput {
  orgId: string;
  actor: ActorRef;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  authorization: string;
  result: string;
  detail?: Record<string, unknown>;
}

/** Every consequential action records actor, authorization basis and result. */
export async function recordAudit(a: AuditInput): Promise<void> {
  const actorId = a.actor.type === "user" ? a.actor.ctx.userId : a.actor.type === "agent" ? a.actor.agent : "system";
  const label = a.actor.type === "user" ? a.actor.ctx.name : a.actor.type === "agent" ? a.actor.agent : "Margin";
  await db().run(
    `INSERT INTO audit_events (id, org_id, actor_type, actor_id, actor_label, action, entity_type, entity_id, authorization_basis, result, detail, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [newId("aud"), a.orgId, a.actor.type, actorId, label, a.action, a.entityType ?? null, a.entityId ?? null, a.authorization, a.result, json.str(a.detail ?? {}), new Date().toISOString()],
  );
}

export interface AuditRow {
  id: string;
  actor_type: string;
  actor_label: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  authorization: string;
  result: string;
  detail: string;
  created_at: string;
}

export async function listAudit(ctx: Ctx, opts: { entityId?: string; limit?: number; actorType?: string } = {}): Promise<AuditRow[]> {
  const where = ["org_id = ?"];
  const params: (string | number)[] = [ctx.orgId];
  if (opts.entityId) {
    where.push("entity_id = ?");
    params.push(opts.entityId);
  }
  if (opts.actorType) {
    where.push("actor_type = ?");
    params.push(opts.actorType);
  }
  params.push(opts.limit ?? 200);
  return db().all<AuditRow>(`SELECT id, actor_type, actor_id, actor_label, action, entity_type, entity_id, authorization_basis AS authorization, result, detail, created_at FROM audit_events WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ?`, params);
}
