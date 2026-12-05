import { z } from "zod";
import { db } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { assertCan, NotFoundError, ValidationError, type Ctx } from "./context";
import { recordAudit } from "./audit";
import { getPolicy } from "./policies";
import { createApproval } from "./approval-store";
import { addEvent } from "./suppliers";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a full date");

export const PurchaseOrderInput = z.object({
  supplierId: z.string().min(1),
  requestId: z.string().optional().transform((v) => v || null),
  item: z.string().trim().min(2, "Describe the item").max(200),
  category: z.string().trim().max(80).default("General"),
  department: z.string().trim().max(80).default("General"),
  quantity: z.coerce.number().positive("Quantity must be greater than zero"),
  unitPrice: z.coerce.number().positive("Unit price must be greater than zero"),
  promisedDate: isoDate.optional().or(z.literal("")).transform((v) => v || null),
});

/**
 * A purchase order is a commitment, so it is never issued directly: this creates an approval,
 * and the PO is issued when someone whose limit covers the total approves it.
 */
export async function requestPurchaseOrder(ctx: Ctx, input: unknown): Promise<string> {
  assertCan(ctx, "sourcing.manage");
  const parsed = PurchaseOrderInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const p = parsed.data;
  const s = await db().get<{ name: string; archived_at: string | null; payment_hold: number; status: string }>("SELECT name, archived_at, payment_hold, status FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, p.supplierId]);
  if (!s) throw new NotFoundError("Supplier");
  if (s.archived_at || s.status === "suspended") throw new ValidationError(`${s.name} is ${s.archived_at ? "archived" : "suspended"}, so it can't receive orders.`);
  if (s.payment_hold) throw new ValidationError(`${s.name}'s payment details changed recently and haven't been verified. New commitments are blocked until they are.`);
  if (p.requestId) {
    const r = await db().get<{ status: string }>("SELECT status FROM purchase_requests WHERE org_id = ? AND id = ?", [ctx.orgId, p.requestId]);
    if (!r) throw new NotFoundError("Purchase request");
    if (["pending_approval", "rejected", "cancelled", "closed"].includes(r.status)) throw new ValidationError(`The request is ${r.status.replace(/_/g, " ")}, so it can't be ordered against.`);
  }
  const total = Math.round(p.quantity * p.unitPrice * 100) / 100;
  const policy = await getPolicy(ctx.orgId);
  if (total > policy.maxTotalPurchase) throw new ValidationError(`$${total.toLocaleString("en-US")} is above your organization's largest allowed purchase ($${policy.maxTotalPurchase.toLocaleString("en-US")}).`);
  const entityId = p.requestId ?? p.supplierId;
  const waiting = await db().all<{ payload: string }>("SELECT payload FROM approvals WHERE org_id = ? AND kind = 'purchase_order' AND status = 'pending' AND entity_id = ?", [ctx.orgId, entityId]);
  if (waiting.some((w) => (JSON.parse(w.payload) as { supplierId?: string; item?: string }).supplierId === p.supplierId && (JSON.parse(w.payload) as { item?: string }).item?.toLowerCase() === p.item.toLowerCase())) {
    throw new ValidationError("An order for this item from this supplier is already waiting for approval.");
  }
  return db().tx(async () => {
    const id = await createApproval({
      orgId: ctx.orgId,
      kind: "purchase_order",
      entityType: p.requestId ? "purchase_request" : "supplier",
      entityId,
      title: `Purchase order: ${p.quantity.toLocaleString("en-US")} × ${p.item} from ${s.name}`,
      summary: `$${total.toLocaleString("en-US")} at $${p.unitPrice} per unit${p.promisedDate ? `, promised for ${p.promisedDate}` : ""}. Requested by ${ctx.name}.`,
      amount: total,
      requiredPermission: "commitments.approve",
      requestedBy: ctx.userId,
      requesterUserId: ctx.userId,
      payload: { supplierId: p.supplierId, item: p.item, category: p.category, department: p.department, quantity: p.quantity, unitPrice: p.unitPrice, promisedDate: p.promisedDate },
    });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "purchase_order.requested", entityType: "supplier", entityId: p.supplierId, authorization: "permission:sourcing.manage", result: "pending_approval", detail: { approvalId: id, total } });
    return id;
  });
}

export const DeliveryInput = z.object({
  deliveredDate: isoDate,
  quantity: z.coerce.number().positive("Enter the quantity received"),
  defects: z.coerce.number().min(0).default(0),
});

/** Records goods received against a purchase order. Supplier performance is computed from these records. */
export async function recordDelivery(ctx: Ctx, poId: string, input: unknown) {
  assertCan(ctx, "sourcing.manage");
  const parsed = DeliveryInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const v = parsed.data;
  if (v.defects > v.quantity) throw new ValidationError("Defective units can't exceed the quantity received.");
  if (v.deliveredDate > new Date().toISOString().slice(0, 10)) throw new ValidationError("The delivery date can't be in the future.");
  await db().tx(async () => {
    const po = await db().get<{ id: string; po_number: string; supplier_id: string; quantity: number; promised_date: string | null; ordered_on: string; status: string }>(
      "SELECT id, po_number, supplier_id, quantity, promised_date, ordered_on, status FROM purchase_orders WHERE org_id = ? AND id = ? FOR UPDATE",
      [ctx.orgId, poId],
    );
    if (!po) throw new NotFoundError("Purchase order");
    if (po.status === "cancelled") throw new ValidationError("This order was cancelled.");
    const received = (await db().get<{ q: number | null }>("SELECT SUM(quantity) q FROM deliveries WHERE org_id = ? AND po_id = ?", [ctx.orgId, poId]))!.q ?? 0;
    if (received + v.quantity > po.quantity * 1.1) throw new ValidationError(`That would bring receipts to ${received + v.quantity}, more than the ${po.quantity} ordered.`);
    await db().run("INSERT INTO deliveries (id, org_id, po_id, supplier_id, promised_date, delivered_date, quantity, defects, recorded_by) VALUES (?,?,?,?,?::date,?::date,?,?,?)", [
      newId("dlv"),
      ctx.orgId,
      poId,
      po.supplier_id,
      po.promised_date ?? po.ordered_on,
      v.deliveredDate,
      v.quantity,
      v.defects,
      ctx.userId,
    ]);
    const done = received + v.quantity >= po.quantity;
    await db().run("UPDATE purchase_orders SET status = ? WHERE org_id = ? AND id = ?", [done ? "delivered" : "partially_delivered", ctx.orgId, poId]);
    const late = Boolean(po.promised_date && v.deliveredDate > po.promised_date);
    await addEvent(ctx.orgId, po.supplier_id, "delivery", `${po.po_number}: ${v.quantity} received${late ? " late" : ""}`, v.defects ? `${v.defects} defective.` : "", ctx.name);
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "purchase_order.delivery_recorded", entityType: "purchase_order", entityId: poId, authorization: "permission:sourcing.manage", result: "success", detail: { quantity: v.quantity, defects: v.defects, late } });
  });
}
