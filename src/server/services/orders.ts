import { z } from "zod";
import { db } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { assertCan, NotFoundError, ValidationError, type Ctx } from "./context";
import { recordAudit } from "./audit";
import { getPolicy } from "./policies";
import { createApproval } from "./approval-store";
import { addEvent } from "./suppliers";
import { sendEmail } from "./mail";
import { round2 } from "@/shared/money";
import { isRealDate, latestToday } from "@/shared/dates";

const isoDate = z.string().refine(isRealDate, "Enter a real date.");
// Quantities are stored to 3 decimals and prices to 4, so smaller values would round to zero.
const qty = z.coerce.number({ message: "Enter a number" }).refine((v) => Number.isFinite(v) && v >= 0.001, "Quantity must be at least 0.001").refine((v) => v < 1e12, "That quantity is too large");
const price = z.coerce.number({ message: "Enter a number" }).refine((v) => Number.isFinite(v) && v >= 0.0001, "Unit price must be greater than zero").refine((v) => v < 1e12, "That price is too large");

export const PurchaseOrderInput = z.object({
  supplierId: z.string().min(1),
  requestId: z.string().optional().transform((v) => v || null),
  item: z.string().trim().min(2, "Describe the item").max(200),
  category: z.string().trim().max(80).default("General"),
  department: z.string().trim().max(80).default("General"),
  quantity: qty,
  unitPrice: price,
  promisedDate: isoDate.optional().or(z.literal("")).transform((v) => v || null),
  shipping: z.coerce.number().min(0).default(0),
  unit: z.string().trim().max(20).default("units"),
  deliveryLocation: z.string().trim().max(200).optional().transform((v) => v || null),
  paymentTerms: z.string().trim().max(120).optional().transform((v) => v || null),
  eventId: z.string().optional().transform((v) => v || null),
  quotationId: z.string().optional().transform((v) => v || null),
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
  if (p.promisedDate && p.promisedDate < new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)) throw new ValidationError("The delivery date is in the past.");
  const total = round2(p.quantity * p.unitPrice + p.shipping);
  const policy = await getPolicy(ctx.orgId);
  if (total > policy.maxTotalPurchase) throw new ValidationError(`$${total.toLocaleString("en-US")} is above your organization's largest allowed purchase ($${policy.maxTotalPurchase.toLocaleString("en-US")}).`);
  const entityId = p.requestId ?? p.supplierId;
  return db().tx(async () => {
    // Serialise requests for the same award or request, so a double-click or two tabs can't create two orders.
    await db().get("SELECT pg_advisory_xact_lock(hashtext(?))", [`po:${ctx.orgId}:${p.eventId ?? entityId}`]);
    if (p.eventId) {
      const issued = await db().get<{ po_number: string }>("SELECT po_number FROM purchase_orders WHERE org_id = ? AND event_id = ? AND status <> 'cancelled'", [ctx.orgId, p.eventId]);
      if (issued) throw new ValidationError(`${issued.po_number} was already issued for this event.`);
    }
    const waiting = await db().all<{ payload: string }>("SELECT payload FROM approvals WHERE org_id = ? AND kind = 'purchase_order' AND status = 'pending' AND entity_id = ?", [ctx.orgId, entityId]);
    const same = (w: { payload: string }) => {
      const x = JSON.parse(w.payload) as { supplierId?: string; item?: string; eventId?: string };
      return p.eventId ? x.eventId === p.eventId : x.supplierId === p.supplierId && x.item?.toLowerCase() === p.item.toLowerCase();
    };
    if (waiting.some(same)) throw new ValidationError(p.eventId ? "An order for this event is already waiting for approval." : "An order for this item from this supplier is already waiting for approval.");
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
      payload: {
        supplierId: p.supplierId, item: p.item, category: p.category, department: p.department, quantity: p.quantity, unitPrice: p.unitPrice, promisedDate: p.promisedDate,
        shipping: p.shipping, unit: p.unit, deliveryLocation: p.deliveryLocation, paymentTerms: p.paymentTerms, eventId: p.eventId, quotationId: p.quotationId,
      },
    });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "purchase_order.requested", entityType: "supplier", entityId: p.supplierId, authorization: "permission:sourcing.manage", result: "pending_approval", detail: { approvalId: id, total } });
    return id;
  });
}

export const DeliveryInput = z.object({
  deliveredDate: isoDate,
  quantity: qty,
  defects: z.coerce.number().min(0).default(0),
  note: z.string().trim().max(1000).default(""),
});

/** Records goods received against a purchase order. Supplier performance is computed from these records. */
export async function recordDelivery(ctx: Ctx, poId: string, input: unknown) {
  assertCan(ctx, "sourcing.manage");
  const parsed = DeliveryInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const v = parsed.data;
  if (v.defects > v.quantity) throw new ValidationError("Defective units can't exceed the quantity received.");
  if (v.deliveredDate > latestToday()) throw new ValidationError("The delivery date can't be in the future.");
  await db().tx(async () => {
    const po = await db().get<{ id: string; po_number: string; supplier_id: string; quantity: number; promised_date: string | null; ordered_on: string; status: string }>(
      "SELECT id, po_number, supplier_id, quantity, promised_date, ordered_on, status FROM purchase_orders WHERE org_id = ? AND id = ? FOR UPDATE",
      [ctx.orgId, poId],
    );
    if (!po) throw new NotFoundError("Purchase order");
    if (po.status === "cancelled" || po.status === "closed_short") throw new ValidationError("This order is closed, so nothing more can be received against it.");
    if (v.deliveredDate < String(po.ordered_on).slice(0, 10)) throw new ValidationError(`Goods can't arrive before the order was placed (${String(po.ordered_on).slice(0, 10)}).`);
    if (v.defects > 0 && !v.note) throw new ValidationError("Describe the defects, so the supplier record explains them.");
    const received = (await db().get<{ q: number | null }>("SELECT SUM(quantity) q FROM deliveries WHERE org_id = ? AND po_id = ?", [ctx.orgId, poId]))!.q ?? 0;
    if (received + v.quantity > po.quantity * 1.1) throw new ValidationError(`That would bring receipts to ${received + v.quantity}, more than the ${po.quantity} ordered.`);
    await db().run("INSERT INTO deliveries (id, org_id, po_id, supplier_id, promised_date, delivered_date, quantity, defects, recorded_by, note) VALUES (?,?,?,?,?::date,?::date,?,?,?,?)", [
      newId("dlv"),
      ctx.orgId,
      poId,
      po.supplier_id,
      po.promised_date ?? po.ordered_on,
      v.deliveredDate,
      v.quantity,
      v.defects,
      ctx.userId,
      v.note,
    ]);
    const done = received + v.quantity >= po.quantity;
    await db().run("UPDATE purchase_orders SET status = ? WHERE org_id = ? AND id = ?", [done ? "delivered" : "partially_delivered", ctx.orgId, poId]);
    const late = Boolean(po.promised_date && v.deliveredDate > po.promised_date);
    await addEvent(ctx.orgId, po.supplier_id, "delivery", `${po.po_number}: ${v.quantity} received${late ? " late" : ""}`, [v.defects ? `${v.defects} defective.` : "", v.note].filter(Boolean).join(" "), ctx.name, { type: "purchase_order", id: poId });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "purchase_order.delivery_recorded", entityType: "purchase_order", entityId: poId, authorization: "permission:sourcing.manage", result: "success", detail: { quantity: v.quantity, defects: v.defects, late, note: v.note || undefined } });
  });
}

// ---------------------------------------------------------------- Ordering from an award

/**
 * Raises the purchase order for an awarded sourcing event from the awarded supplier's quotation,
 * so quantity, price, freight and terms aren't typed again. It still goes through approval.
 */
export async function requestOrderFromAward(ctx: Ctx, eventId: string, input: { promisedDate?: string | null } = {}): Promise<string> {
  assertCan(ctx, "sourcing.manage");
  const e = await db().get<{ id: string; reference: string; status: string; awarded_supplier_id: string | null; request_id: string }>(
    "SELECT id, reference, status, awarded_supplier_id, request_id FROM sourcing_events WHERE org_id = ? AND id = ?",
    [ctx.orgId, eventId],
  );
  if (!e) throw new NotFoundError("Sourcing event");
  if (e.status !== "awarded" || !e.awarded_supplier_id) throw new ValidationError("Order from an event once its award is approved.");
  // Duplicate checks (an order already issued or waiting for this event) run under a lock in requestPurchaseOrder.
  const q = await db().get<{ id: string; unit_price: number | null; quantity: number | null; shipping: number | null; payment_terms: string | null; delivery_days: number | null }>(
    "SELECT id, unit_price, quantity, shipping, payment_terms, delivery_days FROM quotations WHERE org_id = ? AND event_id = ? AND supplier_id = ? ORDER BY received_at DESC LIMIT 1",
    [ctx.orgId, eventId, e.awarded_supplier_id],
  );
  if (!q || q.unit_price == null) throw new ValidationError("The awarded proposal has no unit price. Record the supplier's price on the event first.");
  const r = await db().get<{ title: string; category: string; department: string; quantity: number; unit: string; delivery_location: string | null }>(
    "SELECT title, category, department, quantity, unit, delivery_location FROM purchase_requests WHERE org_id = ? AND id = ?",
    [ctx.orgId, e.request_id],
  );
  if (!r) throw new NotFoundError("Purchase request");
  const promised = input.promisedDate || (q.delivery_days ? new Date(Date.now() + Number(q.delivery_days) * 86_400_000).toISOString().slice(0, 10) : "");
  return requestPurchaseOrder(ctx, {
    supplierId: e.awarded_supplier_id,
    requestId: e.request_id,
    item: r.title,
    category: r.category,
    department: r.department,
    quantity: Number(q.quantity ?? r.quantity),
    unitPrice: Number(q.unit_price),
    shipping: Number(q.shipping ?? 0),
    unit: r.unit,
    deliveryLocation: r.delivery_location ?? "",
    paymentTerms: q.payment_terms ?? "",
    promisedDate: promised,
    eventId,
    quotationId: q.id,
  });
}

// ---------------------------------------------------------------- Reading orders

export interface OrderRow {
  id: string;
  po_number: string;
  item: string;
  category: string;
  department: string;
  quantity: number;
  unit: string;
  unit_price: number;
  shipping: number;
  total: number;
  original_total: number | null;
  status: string;
  ordered_on: string;
  promised_date: string | null;
  confirmed_date: string | null;
  supplier_id: string;
  supplier_name: string;
  request_id: string | null;
  request_reference: string | null;
  event_id: string | null;
  received: number;
  defects: number;
  acknowledged_at: string | null;
  sent_at: string | null;
}

const ORDER_SELECT = `SELECT p.id, p.po_number, p.item, p.category, p.department, p.quantity, p.unit, p.unit_price, p.shipping, p.total, p.original_total, p.status, p.ordered_on,
  p.promised_date, p.confirmed_date, p.supplier_id, s.name AS supplier_name, p.request_id, r.reference AS request_reference, p.event_id, p.acknowledged_at, p.sent_at,
  COALESCE((SELECT SUM(d.quantity) FROM deliveries d WHERE d.org_id = p.org_id AND d.po_id = p.id), 0) AS received,
  COALESCE((SELECT SUM(d.defects) FROM deliveries d WHERE d.org_id = p.org_id AND d.po_id = p.id), 0) AS defects
  FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN purchase_requests r ON r.id = p.request_id`;

const num = <T extends OrderRow>(o: T): T => ({ ...o, quantity: Number(o.quantity), unit_price: Number(o.unit_price), shipping: Number(o.shipping), total: Number(o.total), received: Number(o.received), defects: Number(o.defects), original_total: o.original_total == null ? null : Number(o.original_total) });

/** Every purchase order in the organization, newest first, with received and outstanding quantities. */
export async function listOrders(ctx: Ctx): Promise<OrderRow[]> {
  assertCan(ctx, "suppliers.read");
  return (await db().all<OrderRow>(`${ORDER_SELECT} WHERE p.org_id = ? ORDER BY p.ordered_on DESC, p.po_number DESC LIMIT 2000`, [ctx.orgId])).map(num);
}

export async function getOrder(ctx: Ctx, id: string) {
  assertCan(ctx, "suppliers.read");
  const o = await db().get<OrderRow & { approval_id: string | null; delivery_location: string | null; payment_terms: string | null; supplier_reference: string | null; cancel_reason: string | null; cancelled_at: string | null; send_error: string | null; sent_to: string | null; created_by: string | null }>(
    `${ORDER_SELECT.replace("p.acknowledged_at, p.sent_at,", "p.acknowledged_at, p.sent_at, p.approval_id, p.delivery_location, p.payment_terms, p.supplier_reference, p.cancel_reason, p.cancelled_at, p.send_error, p.sent_to, p.created_by,")} WHERE p.org_id = ? AND p.id = ?`,
    [ctx.orgId, id],
  );
  if (!o) throw new NotFoundError("Purchase order");
  const deliveries = await db().all<{ id: string; delivered_date: string; quantity: number; defects: number; note: string; recorded_by_name: string | null; created_at: string }>(
    "SELECT d.id, d.delivered_date, d.quantity, d.defects, d.note, u.name AS recorded_by_name, d.created_at FROM deliveries d LEFT JOIN users u ON u.id = d.recorded_by WHERE d.org_id = ? AND d.po_id = ? ORDER BY d.delivered_date, d.created_at",
    [ctx.orgId, id],
  );
  const approval = o.approval_id
    ? await db().get<{ decided_at: string | null; decided_by_name: string | null; requested_by_name: string | null }>(
        "SELECT a.decided_at, du.name AS decided_by_name, ru.name AS requested_by_name FROM approvals a LEFT JOIN users du ON du.id = a.decided_by LEFT JOIN users ru ON ru.id = a.requester_user_id WHERE a.org_id = ? AND a.id = ?",
        [ctx.orgId, o.approval_id],
      )
    : undefined;
  const org = await db().get<{ name: string; country: string | null; website: string | null }>("SELECT name, country, website FROM organizations WHERE id = ?", [ctx.orgId]);
  const contact = await db().get<{ name: string; email: string | null }>("SELECT name, email FROM supplier_contacts WHERE org_id = ? AND supplier_id = ? AND email IS NOT NULL AND email <> '' ORDER BY verified DESC, created_at LIMIT 1", [ctx.orgId, o.supplier_id]);
  return { order: num(o), deliveries: deliveries.map((d) => ({ ...d, quantity: Number(d.quantity), defects: Number(d.defects) })), approval: approval ?? null, org: org!, contact: contact ?? null };
}

// ---------------------------------------------------------------- Lifecycle

const OPEN = ["issued", "acknowledged", "partially_delivered"];

export const AcknowledgeInput = z.object({
  supplierReference: z.string().trim().max(80).default(""),
  confirmedDate: isoDate.optional().or(z.literal("")).transform((v) => v || null),
});

/** Records that the supplier confirmed the order (by email, portal or phone), with their reference and delivery date. */
export async function acknowledgeOrder(ctx: Ctx, id: string, input: unknown) {
  assertCan(ctx, "sourcing.manage");
  const parsed = AcknowledgeInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const v = parsed.data;
  await db().tx(async () => {
    const o = await db().get<{ status: string; po_number: string; supplier_id: string; acknowledged_at: string | null }>("SELECT status, po_number, supplier_id, acknowledged_at FROM purchase_orders WHERE org_id = ? AND id = ? FOR UPDATE", [ctx.orgId, id]);
    if (!o) throw new NotFoundError("Purchase order");
    if (!OPEN.includes(o.status)) throw new ValidationError(`This order is ${o.status.replace(/_/g, " ")}.`);
    if (o.acknowledged_at) throw new ValidationError("The supplier's acknowledgement is already recorded.");
    if (!v.supplierReference && !v.confirmedDate) throw new ValidationError("Enter the supplier's order reference or the delivery date they confirmed.");
    await db().run(
      "UPDATE purchase_orders SET acknowledged_at = ?, acknowledged_by = ?, supplier_reference = ?, confirmed_date = ?::date, status = CASE WHEN status = 'issued' THEN 'acknowledged' ELSE status END WHERE org_id = ? AND id = ?",
      [new Date().toISOString(), ctx.userId, v.supplierReference || null, v.confirmedDate, ctx.orgId, id],
    );
    await addEvent(ctx.orgId, o.supplier_id, "purchase_order", `${o.po_number} acknowledged by the supplier`, [v.supplierReference ? `Their reference: ${v.supplierReference}.` : "", v.confirmedDate ? `Confirmed delivery: ${v.confirmedDate}.` : ""].filter(Boolean).join(" "), ctx.name, { type: "purchase_order", id });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "purchase_order.acknowledged", entityType: "purchase_order", entityId: id, authorization: "permission:sourcing.manage", result: "success", detail: { supplierReference: v.supplierReference || undefined, confirmedDate: v.confirmedDate } });
  });
}

/**
 * Cancels an order. With nothing received it is cancelled outright and leaves spend; with part received,
 * the open remainder is cancelled ("closed short") and the order's value drops to what was received.
 */
export async function cancelOrder(ctx: Ctx, id: string, reason: string) {
  assertCan(ctx, "sourcing.manage");
  const why = reason.trim();
  if (why.length < 5) throw new ValidationError("Say why the order is being cancelled.");
  return db().tx(async () => {
    const o = await db().get<{ status: string; po_number: string; supplier_id: string; quantity: number; unit_price: number; shipping: number; total: number }>(
      "SELECT status, po_number, supplier_id, quantity, unit_price, shipping, total FROM purchase_orders WHERE org_id = ? AND id = ? FOR UPDATE",
      [ctx.orgId, id],
    );
    if (!o) throw new NotFoundError("Purchase order");
    if (!OPEN.includes(o.status)) throw new ValidationError(`This order is ${o.status.replace(/_/g, " ")}, so it can't be cancelled.`);
    const received = Number((await db().get<{ q: number | null }>("SELECT SUM(quantity) q FROM deliveries WHERE org_id = ? AND po_id = ?", [ctx.orgId, id]))!.q ?? 0);
    const now = new Date().toISOString();
    const status = received > 0 ? "closed_short" : "cancelled";
    const newTotal = received > 0 ? round2(received * Number(o.unit_price) + Number(o.shipping)) : Number(o.total);
    await db().run(
      "UPDATE purchase_orders SET status = ?, cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, original_total = total, total = ? WHERE org_id = ? AND id = ?",
      [status, now, ctx.userId, why, newTotal, ctx.orgId, id],
    );
    await addEvent(ctx.orgId, o.supplier_id, "purchase_order", received > 0 ? `${o.po_number} closed short at ${received} of ${Number(o.quantity)}` : `${o.po_number} cancelled`, why, ctx.name, { type: "purchase_order", id });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: received > 0 ? "purchase_order.closed_short" : "purchase_order.cancelled", entityType: "purchase_order", entityId: id, authorization: "permission:sourcing.manage", result: "success", detail: { reason: why, received, totalBefore: Number(o.total), totalAfter: newTotal } });
    return status;
  });
}

/** The order as plain text, for email and for the printed document. */
export function orderText(d: Awaited<ReturnType<typeof getOrder>>): string {
  const o = d.order;
  const lines = [
    `Purchase order ${o.po_number}`,
    `From: ${d.org.name}`,
    `To: ${o.supplier_name}`,
    `Date: ${o.ordered_on.slice(0, 10)}`,
    "",
    `Item: ${o.item}`,
    `Quantity: ${o.quantity.toLocaleString("en-US")} ${o.unit}`,
    `Unit price: $${o.unit_price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`,
    ...(o.shipping ? [`Freight: $${o.shipping.toLocaleString("en-US", { minimumFractionDigits: 2 })}`] : []),
    `Total: $${(o.original_total ?? o.total).toLocaleString("en-US", { minimumFractionDigits: 2 })}`,
    ...(o.promised_date ? [`Deliver by: ${o.promised_date.slice(0, 10)}`] : []),
    ...(d.order.delivery_location ? [`Deliver to: ${d.order.delivery_location}`] : []),
    ...(d.order.payment_terms ? [`Payment terms: ${d.order.payment_terms}`] : []),
    "",
    `Please confirm this order and quote ${o.po_number} on your acknowledgement, delivery note and invoice.`,
  ];
  return lines.join("\n");
}

/**
 * Emails the order to the supplier's contact from the organization's mailbox. The result is recorded
 * exactly as the provider reported it: sent, or not sent with the reason.
 */
export async function sendOrder(ctx: Ctx, id: string): Promise<{ ok: boolean; message: string }> {
  assertCan(ctx, "communications.send");
  const d = await getOrder(ctx, id);
  if (!OPEN.includes(d.order.status)) throw new ValidationError(`This order is ${d.order.status.replace(/_/g, " ")}.`);
  const policy = await getPolicy(ctx.orgId);
  if (policy.emergencyStop) throw new ValidationError("Emergency stop is active. Outbound messages are halted.");
  if (!policy.allowedChannels.includes("email")) throw new ValidationError("Email is not an authorized communication channel in your policy.");
  const out = await sendEmail(ctx.orgId, { to: d.contact?.email ?? null, subject: `Purchase order ${d.order.po_number} from ${d.org.name}`, body: orderText(d) });
  const now = new Date().toISOString();
  if (out.ok) {
    await db().run("UPDATE purchase_orders SET sent_at = ?, sent_to = ?, send_error = NULL WHERE org_id = ? AND id = ?", [now, d.contact!.email, ctx.orgId, id]);
    await addEvent(ctx.orgId, d.order.supplier_id, "purchase_order", `${d.order.po_number} emailed`, `Sent from ${out.from} to ${d.contact!.email}.`, ctx.name, { type: "purchase_order", id });
  } else {
    await db().run("UPDATE purchase_orders SET send_error = ? WHERE org_id = ? AND id = ?", [out.reason, ctx.orgId, id]);
  }
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: out.ok ? "purchase_order.sent" : "purchase_order.send_failed", entityType: "purchase_order", entityId: id, authorization: "permission:communications.send", result: out.ok ? "success" : "not_sent", detail: out.ok ? { to: d.contact!.email } : { reason: out.reason } });
  return out.ok ? { ok: true, message: `${d.order.po_number} emailed to ${d.contact!.email} from ${out.from}.` } : { ok: false, message: out.reason };
}

/** For a sourcing event: the order raised from it, or a pending request for one. */
export async function orderForEvent(ctx: Ctx, eventId: string): Promise<{ order: { id: string; po_number: string; status: string } | null; pending: boolean }> {
  const order = await db().get<{ id: string; po_number: string; status: string }>("SELECT id, po_number, status FROM purchase_orders WHERE org_id = ? AND event_id = ? AND status <> 'cancelled' ORDER BY ordered_on DESC LIMIT 1", [ctx.orgId, eventId]);
  if (order) return { order, pending: false };
  const waiting = await db().all<{ payload: string }>("SELECT payload FROM approvals WHERE org_id = ? AND kind = 'purchase_order' AND status = 'pending'", [ctx.orgId]);
  return { order: null, pending: waiting.some((w) => (JSON.parse(w.payload) as { eventId?: string }).eventId === eventId) };
}
