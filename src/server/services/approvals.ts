import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { round2 } from "@/shared/money";
import { findDuplicates } from "@/server/domain/security";
import { annualUnits } from "@/server/domain/negotiation";
import type { Permission } from "@/server/auth/rbac";
import { assertCan, type Ctx, ForbiddenError, NotFoundError, ValidationError } from "./context";
import { recordAudit } from "./audit";
import { notify } from "./notifications";
import { addEvent } from "./suppliers";
import { negotiationInternals, sendMessage } from "./negotiations";
import { createApproval } from "./approval-store";
import { dateOffset, nextSequence } from "@/server/db/sql";

export interface ApprovalRow {
  id: string;
  kind: string;
  entity_type: string;
  entity_id: string;
  title: string;
  summary: string;
  amount: number | null;
  required_permission: string;
  requested_by: string;
  requester_user_id: string | null;
  requested_by_name: string | null;
  status: string;
  decided_by: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  payload: string;
  created_at: string;
}

export async function listApprovals(ctx: Ctx, status: "pending" | "decided" | "all" = "pending"): Promise<ApprovalRow[]> {
  const where = status === "pending" ? "AND a.status = 'pending'" : status === "decided" ? "AND a.status != 'pending'" : "";
  return db().all<ApprovalRow>(
    `SELECT a.*, ru.name AS requested_by_name, du.name AS decided_by_name FROM approvals a
     LEFT JOIN users ru ON ru.id = a.requested_by LEFT JOIN users du ON du.id = a.decided_by
     WHERE a.org_id = ? ${where} ORDER BY a.created_at DESC`,
    [ctx.orgId],
  );
}

export async function pendingApprovalCount(ctx: Ctx): Promise<number> {
  return (await db().get<{ c: number }>("SELECT COUNT(*) c FROM approvals WHERE org_id = ? AND status = 'pending'", [ctx.orgId]))!.c;
}

const COMMITMENT_KINDS = new Set(["accept_offer", "contract_execution", "purchase_order", "award", "policy_exception", "purchase_request"]);

/**
 * Server-side decision: permission, segregation of duties and approval limit are
 * checked here, then the effect is applied in the same transaction.
 */
export async function decideApproval(ctx: Ctx, id: string, decision: "approve" | "reject", note = "") {
  const a = await db().get<ApprovalRow & { requester_user_id: string | null }>("SELECT a.*, NULL AS requested_by_name, NULL AS decided_by_name FROM approvals a WHERE a.org_id = ? AND a.id = ?", [ctx.orgId, id]);
  if (!a) throw new NotFoundError("Approval");
  if (a.status !== "pending") throw new ValidationError(`This approval was already ${a.status}.`);
  assertCan(ctx, a.required_permission as Permission);
  const payload = json.parse<Record<string, unknown>>(a.payload, {});
  if (a.requester_user_id === ctx.userId || a.requested_by === ctx.userId || payload.requestedByUser === ctx.userId) {
    throw new ForbiddenError("You requested this action, so a different person must approve it.");
  }
  if (decision === "approve" && COMMITMENT_KINDS.has(a.kind)) {
    if (a.amount == null) {
      // No amount means the limit can't be checked, so only an administrator may approve it.
      if (ctx.role !== "admin") throw new ForbiddenError("This commitment has no stated amount, so it can't be checked against your approval limit. An administrator must approve it.");
    } else if (a.amount > ctx.approvalLimit) {
      throw new ForbiddenError(`This commitment ($${Math.round(a.amount).toLocaleString("en-US")}) exceeds your approval limit of $${ctx.approvalLimit.toLocaleString("en-US")}.`);
    }
  }
  if (decision === "reject" && note.trim().length < 3) throw new ValidationError("Give a short reason for rejecting.");
  const now = new Date().toISOString();
  const effects: string[] = [];
  const alreadyDecided = () => new ValidationError("Someone else decided this approval a moment ago. Refresh to see the outcome.");

  if (a.kind === "send_message" && decision === "approve") {
    // Claim the approval first (compare-and-set), so two approvers can't both send.
    const claim = await db().run("UPDATE approvals SET status = 'processing', decided_by = ?, decided_at = ? WHERE org_id = ? AND id = ? AND status = 'pending'", [ctx.userId, now, ctx.orgId, id]);
    if (!claim.changes) throw alreadyDecided();
    try {
      const n = await negotiationInternals.load(ctx, a.entity_id);
      const out = await sendMessage(ctx, n.id, String(payload.messageId), { type: "agent", agent: "Negotiation Agent" }, `approval ${id} by ${ctx.name}`);
      effects.push(out.sent ? `Message sent to ${out.to}` : `Approved, but the message was not sent: ${out.reason}`);
    } catch (err) {
      await db().run("UPDATE approvals SET status = 'pending', decided_by = NULL, decided_at = NULL WHERE org_id = ? AND id = ? AND status = 'processing'", [ctx.orgId, id]);
      throw err;
    }
    await db().run("UPDATE approvals SET status = 'approved', decision_note = ? WHERE org_id = ? AND id = ?", [note, ctx.orgId, id]);
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "approval.approved", entityType: a.entity_type, entityId: a.entity_id, authorization: `permission:${a.required_permission}`, result: "success", detail: { approvalId: id, kind: a.kind, note, effects } });
    await notifyOutcome(ctx, a, decision, effects);
    return effects;
  }

  await db().tx(async () => {
    // Compare-and-set inside the transaction: only one decision can win, and if an effect
    // fails the decision is rolled back with it.
    const claim = await db().run("UPDATE approvals SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE org_id = ? AND id = ? AND status = 'pending'", [decision === "approve" ? "approved" : "rejected", ctx.userId, now, note, ctx.orgId, id]);
    if (!claim.changes) throw alreadyDecided();

    if (a.kind === "send_message") {
      const n = await negotiationInternals.load(ctx, a.entity_id);
      await db().run("UPDATE negotiation_messages SET status = 'rejected' WHERE org_id = ? AND id = ?", [ctx.orgId, String(payload.messageId)]);
      if (n.status === "awaiting_approval") await negotiationInternals.setStatus(ctx, n, "send_rejected");
      effects.push("Draft discarded");
    }

    if (a.kind === "purchase_request") {
      const r = await db().run("UPDATE purchase_requests SET status = ?, updated_at = ? WHERE org_id = ? AND id = ? AND status = 'pending_approval'", [decision === "approve" ? "approved" : "rejected", now, ctx.orgId, a.entity_id]);
      if (!r.changes) throw new ValidationError("This request is no longer waiting for approval.");
      effects.push(decision === "approve" ? "Request approved; sourcing can start" : "Request rejected");
    }
    if (a.kind === "policy_exception") {
      const n = await negotiationInternals.load(ctx, a.entity_id);
      if (decision === "approve") {
        await negotiationInternals.setStatus(ctx, n, "reach_agreement");
        await createApproval({
          orgId: ctx.orgId, kind: "accept_offer", entityType: "negotiation", entityId: n.id,
          title: `Accept ${n.supplier_name} at $${(n.supplier_price ?? 0).toFixed(2)}/unit (with exception)`,
          summary: `Policy exception granted by ${ctx.name}: ${note || "no note"}. Commitment still requires approval.`,
          amount: n.supplier_price != null ? round2(n.supplier_price * annualUnits({ quantity: n.quantity, quantityPeriod: n.quantity_period })) : null,
          // The negotiator stays the requester, so neither they nor the person who granted the exception can approve the commitment.
          requiredPermission: "commitments.approve", requestedBy: a.requester_user_id ?? a.requested_by, requesterUserId: a.requester_user_id, payload: { price: n.supplier_price, exception: true, requestedByUser: ctx.userId },
        });
        effects.push("Exception granted; acceptance sent for commitment approval");
      } else {
        effects.push("Exception declined; negotiation remains escalated");
      }
    }

    if (a.kind === "accept_offer") {
      const n = await negotiationInternals.load(ctx, a.entity_id);
      if (decision === "approve") {
        await negotiationInternals.setStatus(ctx, n, "approve_agreement");
        if (n.request_id) await db().run("UPDATE purchase_requests SET status = 'awarded' WHERE org_id = ? AND id = ?", [ctx.orgId, n.request_id]);
        await addEvent(ctx.orgId, n.supplier_id, "decision", `Agreement approved at $${(n.supplier_price ?? 0).toFixed(2)}`, `Approved by ${ctx.name}.`, ctx.name, { type: "negotiation", id: n.id });
        effects.push("Agreement approved");
      } else {
        await negotiationInternals.setStatus(ctx, n, "reject_agreement");
        effects.push("Agreement rejected; negotiation reopened");
      }
    }

    if (a.kind === "contract_execution") {
      if (decision === "approve") {
        const open = (await db().get<{ c: number }>("SELECT COUNT(*) c FROM contract_clauses WHERE org_id = ? AND contract_id = ? AND policy_violation IS NOT NULL AND review_status NOT IN ('resolved','accepted')", [ctx.orgId, a.entity_id]))!.c;
        if (open) throw new ValidationError(`${open} clause(s) still violate policy. Resolve them before authorizing execution.`);
        await db().run("UPDATE contracts SET execution_status = 'authorized', status = 'awaiting_signature' WHERE org_id = ? AND id = ?", [ctx.orgId, a.entity_id]);
        effects.push("Authorized for signature (e-signature integration not configured — sign outside Margin)");
      } else {
        await db().run("UPDATE contracts SET status = 'in_review' WHERE org_id = ? AND id = ?", [ctx.orgId, a.entity_id]);
        effects.push("Returned to review");
      }
    }

    if (a.kind === "purchase_order" && decision === "approve") {
      const p = payload as {
        supplierId: string; quantity: number; unitPrice: number; item: string; department?: string; category?: string; promisedDate?: string | null; confirmDuplicate?: boolean;
        shipping?: number; unit?: string; eventId?: string | null; quotationId?: string | null; deliveryLocation?: string | null; paymentTerms?: string | null;
      };
      // Re-check everything that could have changed since the order was requested: the supplier's standing,
      // the request, and whether this award already has an order. One order per award, even under concurrency.
      const sup = await db().get<{ name: string; archived_at: string | null; status: string; payment_hold: number }>("SELECT name, archived_at, status, payment_hold FROM suppliers WHERE org_id = ? AND id = ? FOR UPDATE", [ctx.orgId, p.supplierId]);
      if (!sup) throw new NotFoundError("Supplier");
      if (sup.archived_at || sup.status === "suspended") throw new ValidationError(`${sup.name} is ${sup.archived_at ? "archived" : "suspended"}, so this order can't be issued. Reject it.`);
      if (sup.payment_hold) throw new ValidationError(`${sup.name}'s payment details changed and haven't been verified. Verify them before approving this order, or reject it.`);
      if (a.entity_type === "purchase_request") {
        const req = await db().get<{ status: string }>("SELECT status FROM purchase_requests WHERE org_id = ? AND id = ? FOR UPDATE", [ctx.orgId, a.entity_id]);
        if (req && ["cancelled", "closed", "rejected"].includes(req.status)) throw new ValidationError(`The purchase request is ${req.status}, so this order can't be issued. Reject it.`);
      }
      if (p.eventId) {
        await db().get("SELECT 1 FROM sourcing_events WHERE org_id = ? AND id = ? FOR UPDATE", [ctx.orgId, p.eventId]);
        const live = await db().get<{ po_number: string }>("SELECT po_number FROM purchase_orders WHERE org_id = ? AND event_id = ? AND status <> 'cancelled'", [ctx.orgId, p.eventId]);
        if (live) throw new ValidationError(`${live.po_number} was already issued for this award. Reject this duplicate.`);
      }
      const recent = await db().all<{ id: string; po_number: string; item: string; quantity: number; ordered_on: string; category: string }>(
        "SELECT id, po_number, item, quantity, ordered_on, category FROM purchase_orders WHERE org_id = ? AND status <> 'cancelled' AND supplier_id = ? AND ordered_on >= ?::date",
        [ctx.orgId, p.supplierId, dateOffset(-14)],
      );
      const dups = findDuplicates({ title: p.item, category: "po", quantity: p.quantity, createdAt: now }, recent.map((r) => ({ id: r.id, title: r.item, category: "po", quantity: r.quantity, createdAt: r.ordered_on })), 14);
      if (dups.length && !p.confirmDuplicate) {
        await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "purchase_order.duplicate_blocked", entityType: "approval", entityId: id, authorization: "duplicate detection", result: "blocked", detail: { duplicates: dups.map((d) => d.id) } });
        throw new ValidationError(`Possible duplicate purchase: ${recent.filter((r) => dups.some((d) => d.id === r.id)).map((r) => r.po_number).join(", ")} was issued in the last 14 days for the same item and quantity.`);
      }
      const seq = await nextSequence(ctx.orgId, "PO", 5001);
      const poId = newId("po");
      await db().run(
        `INSERT INTO purchase_orders (id, org_id, supplier_id, request_id, approval_id, created_by, po_number, item, category, department, quantity, unit_price, shipping, total, status, ordered_on, promised_date,
           event_id, quotation_id, unit, delivery_location, payment_terms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [poId, ctx.orgId, p.supplierId, a.entity_type === "purchase_request" ? a.entity_id : null, id, ctx.userId, `PO-${seq}`, p.item, p.category ?? "General", p.department ?? "Production", p.quantity, p.unitPrice, p.shipping ?? 0, round2(p.quantity * p.unitPrice + (p.shipping ?? 0)), "issued", now.slice(0, 10), p.promisedDate ?? null,
          p.eventId ?? null, p.quotationId ?? null, p.unit ?? "units", p.deliveryLocation ?? null, p.paymentTerms ?? null],
      );
      await addEvent(ctx.orgId, p.supplierId, "purchase_order", `PO-${seq} issued`, `${p.quantity} × ${p.item}`, ctx.name);
      effects.push(`PO-${seq} created`);
    }

    if (a.kind === "award" && decision === "approve") {
      const p = payload as { supplierId: string; eventId: string };
      const sup = await db().get<{ name: string; archived_at: string | null; status: string }>("SELECT name, archived_at, status FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, p.supplierId]);
      if (!sup) throw new NotFoundError("Supplier");
      if (sup.archived_at || sup.status === "suspended") throw new ValidationError(`${sup.name} is ${sup.archived_at ? "archived" : "suspended"}, so it can't be awarded. Reject this award.`);
      // Only an open event can be awarded, and only once: a second award approval can never re-award it.
      const won = await db().run("UPDATE sourcing_events SET status = 'awarded', awarded_supplier_id = ? WHERE org_id = ? AND id = ? AND status NOT IN ('awarded','cancelled')", [p.supplierId, ctx.orgId, a.entity_id]);
      if (!won.changes) throw new ValidationError("This sourcing event is already awarded or cancelled. Reject this award.");
      await db().run("UPDATE approvals SET status = 'superseded', decided_by = ?, decided_at = ?, decision_note = ? WHERE org_id = ? AND entity_id = ? AND kind = 'award' AND status = 'pending' AND id <> ?", [ctx.userId, now, "Another award for this event was approved", ctx.orgId, a.entity_id, id]);
      await db().run("UPDATE purchase_requests SET status = 'awarded' WHERE org_id = ? AND id = (SELECT request_id FROM sourcing_events WHERE org_id = ? AND id = ?)", [ctx.orgId, ctx.orgId, a.entity_id]);
      await addEvent(ctx.orgId, p.supplierId, "decision", "Awarded sourcing event", `Approved by ${ctx.name}.`, ctx.name, { type: "sourcing_event", id: a.entity_id });
      effects.push("Event awarded");
    }

    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: `approval.${decision === "approve" ? "approved" : "rejected"}`, entityType: a.entity_type, entityId: a.entity_id, authorization: `permission:${a.required_permission}; limit $${ctx.approvalLimit.toLocaleString("en-US")}`, result: "success", detail: { approvalId: id, kind: a.kind, note, effects } });
  });
  await notifyOutcome(ctx, a, decision, effects);
  return effects;
}

/** Tells the person who asked how it was decided. */
async function notifyOutcome(ctx: Ctx, a: { title: string; requester_user_id: string | null; entity_type: string; entity_id: string }, decision: "approve" | "reject", effects: string[]) {
  if (!a.requester_user_id) return;
  await notify(ctx.orgId, {
    userId: a.requester_user_id,
    severity: decision === "approve" ? "success" : "warning",
    title: `${decision === "approve" ? "Approved" : "Rejected"} by ${ctx.name}: ${a.title}`,
    body: effects.join(". "),
    link: a.entity_type === "purchase_request" ? `/app/requests/${a.entity_id}` : "/app/approvals",
  });
}
