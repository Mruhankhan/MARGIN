/**
 * Purchase requests, sourcing events (RFQs), quotations and proposal comparison.
 */
import { z } from "zod";
import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { findDuplicates, scanUntrustedText } from "@/server/domain/security";
import { compareQuotes, comparisonSummary, type ComparedQuote, type QuoteInput } from "@/server/domain/comparison";
import { llm } from "@/server/integrations/llm";
import { sendEmail } from "./mail";
import { assertCan, can, type Ctx, ForbiddenError, NotFoundError, ValidationError } from "./context";
import { recordAudit } from "./audit";
import { addEvent } from "./suppliers";
import { getPolicy } from "./policies";
import { nextReference } from "@/server/db/sql";
import { isRealDate } from "@/shared/dates";
import { createApproval, supersedeApprovals } from "./approval-store";

export interface RequestRow {
  id: string;
  reference: string;
  title: string;
  description: string;
  category: string;
  department: string;
  quantity: number;
  unit: string;
  recurrence: string;
  specifications: string;
  needed_by: string | null;
  delivery_location: string | null;
  budget_total: number | null;
  estimated_unit_price: number | null;
  approval_id: string | null;
  required_certifications: string;
  max_lead_time_days: number | null;
  status: string;
  requester_id: string | null;
  requester_name: string | null;
  /** The supplier of the request's latest negotiation, when there is one. */
  supplier_name?: string | null;
  created_at: string;
}

export async function listRequests(ctx: Ctx, f: { status?: string; q?: string } = {}): Promise<RequestRow[]> {
  const rows = await db().all<RequestRow>(
    `SELECT r.*, u.name AS requester_name,
       (SELECT s.name FROM negotiations n JOIN suppliers s ON s.id = n.supplier_id WHERE n.org_id = r.org_id AND n.request_id = r.id ORDER BY n.created_at DESC LIMIT 1) AS supplier_name
     FROM purchase_requests r LEFT JOIN users u ON u.id = r.requester_id WHERE r.org_id = ? ORDER BY r.created_at DESC`,
    [ctx.orgId],
  );
  const q = f.q?.toLowerCase();
  return rows.filter((r) => (!f.status || r.status === f.status) && (!q || `${r.reference} ${r.title} ${r.category} ${r.department}`.toLowerCase().includes(q)));
}

export async function getRequest(ctx: Ctx, id: string) {
  const r = await db().get<RequestRow>("SELECT r.*, u.name AS requester_name FROM purchase_requests r LEFT JOIN users u ON u.id = r.requester_id WHERE r.org_id = ? AND r.id = ?", [ctx.orgId, id]);
  if (!r) throw new NotFoundError("Purchase request");
  return {
    request: { ...r, certs: json.parse<string[]>(r.required_certifications, []) },
    items: (await db().all<{ id: string; name: string; quantity: number; unit: string; specification: string }>("SELECT * FROM purchase_request_items WHERE org_id = ? AND request_id = ?", [ctx.orgId, id])),
    events: (await db().all<{ id: string; reference: string; title: string; status: string; response_due: string | null }>("SELECT * FROM sourcing_events WHERE org_id = ? AND request_id = ? ORDER BY created_at DESC", [ctx.orgId, id])),
    negotiations: (await db().all<{ id: string; reference: string; status: string; supplier_name: string }>("SELECT n.id, n.reference, n.status, s.name AS supplier_name FROM negotiations n JOIN suppliers s ON s.id = n.supplier_id WHERE n.org_id = ? AND n.request_id = ?", [ctx.orgId, id])),
  };
}

export const RequestInput = z.object({
  title: z.string().trim().min(4, "Describe what you need in a few words").max(140),
  description: z.string().trim().max(2000).default(""),
  category: z.string().trim().min(2, "Choose a category"),
  department: z.string().trim().min(2, "Choose a department"),
  quantity: z.coerce.number({ message: "Enter a quantity" }).refine((v) => Number.isFinite(v) && v >= 0.001, "Quantity must be at least 0.001").refine((v) => v < 1e12, "That quantity is too large"),
  unit: z.string().trim().min(1).max(20),
  recurrence: z.enum(["one_time", "week", "month", "quarter", "year"]),
  specifications: z.string().trim().max(4000).default(""),
  neededBy: z.string().optional().transform((v) => v || null).refine((v) => v == null || isRealDate(v), "Enter a real date for when it's needed.")
    .refine((v) => v == null || (v >= "2020-01-01" && v <= `${new Date().getUTCFullYear() + 10}-12-31`), "Enter a needed-by date within the next ten years."),
  deliveryLocation: z.string().trim().max(200).optional(),
  budgetTotal: z.union([z.literal(""), z.coerce.number().positive()]).optional().transform((v) => (v === "" || v == null ? null : v)),
  estimatedUnitPrice: z.union([z.literal(""), z.coerce.number().positive("The estimated unit price must be greater than zero")]).optional().transform((v) => (v === "" || v == null ? null : v)),
  requiredCertifications: z.array(z.string()).default([]),
  maxLeadTimeDays: z.union([z.literal(""), z.coerce.number().int().positive()]).optional().transform((v) => (v === "" || v == null ? null : v)),
  confirmDuplicate: z.boolean().default(false),
});

export class DuplicateRequestError extends ValidationError {
  constructor(public duplicates: { id: string; title: string; reference: string }[]) {
    super(`This looks like a duplicate of ${duplicates.map((d) => d.reference).join(", ")}. Confirm to create it anyway.`);
  }
}


/** The value used to route a request: the budget if given, otherwise quantity times the estimated unit price. */
export function requestValue(r: { quantity: number; estimated_unit_price: number | null; budget_total: number | null }): number | null {
  if (r.budget_total != null) return Number(r.budget_total);
  if (r.estimated_unit_price != null) return Math.round(Number(r.quantity) * Number(r.estimated_unit_price) * 100) / 100;
  return null;
}

/**
 * Routes a request by the organization's approval rules: at or below the threshold it is
 * approved automatically (and recorded); above it a person whose limit covers it must approve.
 * Runs inside the caller's transaction.
 */
async function routeRequest(ctx: Ctx, id: string, reference: string, title: string, value: number): Promise<"approved" | "pending_approval"> {
  const policy = await getPolicy(ctx.orgId);
  if (value <= policy.approvalThreshold) {
    await db().run("UPDATE purchase_requests SET status = 'approved', approval_id = NULL, updated_at = ? WHERE org_id = ? AND id = ?", [new Date().toISOString(), ctx.orgId, id]);
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "request.auto_approved", entityType: "purchase_request", entityId: id, authorization: `policy: value $${value.toLocaleString("en-US")} at or below approval threshold $${policy.approvalThreshold.toLocaleString("en-US")}`, result: "success", detail: { reference, value } });
    return "approved";
  }
  const approvalId = await createApproval({
    orgId: ctx.orgId, kind: "purchase_request", entityType: "purchase_request", entityId: id,
    title: `${reference}: ${title}`,
    summary: `Estimated value $${value.toLocaleString("en-US")}, above the $${policy.approvalThreshold.toLocaleString("en-US")} approval threshold. Requested by ${ctx.name}.`,
    amount: value, requiredPermission: "commitments.approve", requestedBy: ctx.userId, requesterUserId: ctx.userId, payload: { reference },
  });
  await db().run("UPDATE purchase_requests SET status = 'pending_approval', approval_id = ?, updated_at = ? WHERE org_id = ? AND id = ?", [approvalId, new Date().toISOString(), ctx.orgId, id]);
  return "pending_approval";
}

export async function createRequest(ctx: Ctx, input: unknown): Promise<string> {
  assertCan(ctx, "requests.create");
  const parsed = RequestInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const r = parsed.data;
  const now = new Date().toISOString();
  const existing = await db().all<{ id: string; title: string; reference: string; category: string; quantity: number; created_at: string }>(
    "SELECT id, title, reference, category, quantity, created_at FROM purchase_requests WHERE org_id = ? AND status NOT IN ('closed','cancelled')",
    [ctx.orgId],
  );
  const dups = findDuplicates({ title: r.title, category: r.category, quantity: r.quantity, createdAt: now }, existing.map((e) => ({ ...e, createdAt: e.created_at })), 30);
  if (dups.length && !r.confirmDuplicate) {
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "request.duplicate_detected", entityType: "purchase_request", entityId: null, authorization: "permission:requests.create", result: "blocked_pending_confirmation", detail: { duplicates: dups.map((d) => d.id) } });
    throw new DuplicateRequestError(dups.map((d) => ({ id: d.id!, title: d.title, reference: existing.find((e) => e.id === d.id)!.reference })));
  }
  const value = requestValue({ quantity: r.quantity, estimated_unit_price: r.estimatedUnitPrice, budget_total: r.budgetTotal });
  if (value == null) throw new ValidationError("Enter an estimated unit price or a budget, so the request can be routed for approval.");
  const policy = await getPolicy(ctx.orgId);
  if (value > policy.maxTotalPurchase) throw new ValidationError(`The estimated value ($${value.toLocaleString("en-US")}) is above your organization's largest allowed purchase ($${policy.maxTotalPurchase.toLocaleString("en-US")}). An administrator can change this under Policies.`);
  const id = newId("pr");
  let reference = "";
  await db().tx(async () => {
    reference = await nextReference(ctx.orgId, "PR", 1001);
    await db().run(
      `INSERT INTO purchase_requests (id, org_id, reference, title, description, category, department, quantity, unit, recurrence, specifications, needed_by, delivery_location, estimated_unit_price, budget_total, required_certifications, max_lead_time_days, status, requester_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, ctx.orgId, reference, r.title, r.description, r.category, r.department, r.quantity, r.unit, r.recurrence, r.specifications, r.neededBy, r.deliveryLocation ?? null, r.estimatedUnitPrice, r.budgetTotal, json.str(r.requiredCertifications), r.maxLeadTimeDays, "pending_approval", ctx.userId, now],
    );
    await db().run("INSERT INTO purchase_request_items (id, org_id, request_id, name, quantity, unit, specification) VALUES (?,?,?,?,?,?,?)", [newId("pri"), ctx.orgId, id, r.title, r.quantity, r.unit, r.specifications]);
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "request.created", entityType: "purchase_request", entityId: id, authorization: "permission:requests.create", result: dups.length ? "success (duplicate confirmed)" : "success", detail: { reference, value } });
    await routeRequest(ctx, id, reference, r.title, value);
  });
  return id;
}

/**
 * People can only cancel a request, reopen a cancelled or rejected one (it is routed for
 * approval again), or close one that's finished. Approval and award states are set only
 * by the approval engine.
 */
export async function setRequestStatus(ctx: Ctx, id: string, action: string) {
  assertCan(ctx, "requests.create");
  const { request: r } = await getRequest(ctx, id);
  if (r.requester_id !== ctx.userId && !can(ctx, "sourcing.manage")) throw new ForbiddenError("Only the requester or someone who runs sourcing can change this request.");
  const now = new Date().toISOString();
  await db().tx(async () => {
    if (action === "cancel") {
      if (["awarded", "closed", "cancelled"].includes(r.status)) throw new ValidationError(`A request that is ${r.status} can't be cancelled.`);
      await db().run("UPDATE purchase_requests SET status = 'cancelled', updated_at = ? WHERE org_id = ? AND id = ?", [now, ctx.orgId, id]);
      await supersedeApprovals(ctx.orgId, id, "purchase_request", ctx.userId, "Request cancelled");
    } else if (action === "reopen") {
      if (!["cancelled", "rejected"].includes(r.status)) throw new ValidationError("Only cancelled or rejected requests can be reopened.");
      const value = requestValue(r);
      if (value == null) throw new ValidationError("This request has no estimated value. Create a new request with an estimate.");
      await routeRequest(ctx, id, r.reference, r.title, value);
    } else if (action === "close") {
      if (r.status !== "awarded") throw new ValidationError("Only awarded requests can be closed.");
      await db().run("UPDATE purchase_requests SET status = 'closed', updated_at = ? WHERE org_id = ? AND id = ?", [now, ctx.orgId, id]);
    } else {
      throw new ValidationError("Unknown action.");
    }
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: `request.${action}`, entityType: "purchase_request", entityId: id, authorization: r.requester_id === ctx.userId ? "requester" : "permission:sourcing.manage", result: "success", detail: { from: r.status } });
  });
}

/** Statuses in which a request's details can still change: nothing has been sourced or ordered against it. */
export const EDITABLE_REQUEST_STATUSES = ["pending_approval", "approved", "rejected"];

/**
 * Edits a request before any sourcing starts. The requester (or someone who runs sourcing) can edit it
 * while it waits for approval, after approval, or after a rejection. If the value that decides routing
 * changes, any pending approval is withdrawn and the request is routed again, so a larger amount can never
 * ride on an earlier approval. A rejected request goes back for approval with its changes.
 */
export async function updateRequest(ctx: Ctx, id: string, input: unknown): Promise<{ rerouted: boolean; status: string }> {
  assertCan(ctx, "requests.create");
  const parsed = RequestInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const n = parsed.data;
  const value = requestValue({ quantity: n.quantity, estimated_unit_price: n.estimatedUnitPrice, budget_total: n.budgetTotal });
  if (value == null) throw new ValidationError("Enter an estimated unit price or a budget, so the request can be routed for approval.");
  const policy = await getPolicy(ctx.orgId);
  if (value > policy.maxTotalPurchase) throw new ValidationError(`The estimated value ($${value.toLocaleString("en-US")}) is above your organization's largest allowed purchase ($${policy.maxTotalPurchase.toLocaleString("en-US")}).`);
  return db().tx(async () => {
    const r = await db().get<RequestRow>("SELECT * FROM purchase_requests WHERE org_id = ? AND id = ? FOR UPDATE", [ctx.orgId, id]);
    if (!r) throw new NotFoundError("Purchase request");
    if (r.requester_id !== ctx.userId && !can(ctx, "sourcing.manage")) throw new ForbiddenError("Only the requester or someone who runs sourcing can edit this request.");
    if (!EDITABLE_REQUEST_STATUSES.includes(r.status)) throw new ValidationError(`A request that is ${r.status.replace(/_/g, " ")} can't be edited.`);
    const started = await db().get("SELECT 1 FROM sourcing_events WHERE org_id = ? AND request_id = ? UNION ALL SELECT 1 FROM negotiations WHERE org_id = ? AND request_id = ? UNION ALL SELECT 1 FROM purchase_orders WHERE org_id = ? AND request_id = ? LIMIT 1", [ctx.orgId, id, ctx.orgId, id, ctx.orgId, id]);
    if (started) throw new ValidationError("Sourcing has started on this request, so its details are fixed. Cancel it and create a new request instead.");
    const before = requestValue(r);
    const changed: string[] = [];
    const cmp: [string, unknown, unknown][] = [
      ["title", r.title, n.title], ["description", r.description, n.description], ["category", r.category, n.category], ["department", r.department, n.department],
      ["quantity", Number(r.quantity), n.quantity], ["unit", r.unit, n.unit], ["recurrence", r.recurrence, n.recurrence], ["specifications", r.specifications, n.specifications],
      ["neededBy", r.needed_by?.slice(0, 10) ?? null, n.neededBy], ["deliveryLocation", r.delivery_location ?? null, n.deliveryLocation ?? null],
      ["estimatedUnitPrice", r.estimated_unit_price == null ? null : Number(r.estimated_unit_price), n.estimatedUnitPrice], ["budgetTotal", r.budget_total == null ? null : Number(r.budget_total), n.budgetTotal],
      ["requiredCertifications", json.parse<string[]>(r.required_certifications, []).sort().join("|"), [...n.requiredCertifications].sort().join("|")],
      ["maxLeadTimeDays", r.max_lead_time_days ?? null, n.maxLeadTimeDays],
    ];
    for (const [k, a, b] of cmp) if ((a ?? "") !== (b ?? "")) changed.push(k);
    if (!changed.length) return { rerouted: false, status: r.status };
    const now = new Date().toISOString();
    await db().run(
      `UPDATE purchase_requests SET title = ?, description = ?, category = ?, department = ?, quantity = ?, unit = ?, recurrence = ?, specifications = ?, needed_by = ?, delivery_location = ?,
         estimated_unit_price = ?, budget_total = ?, required_certifications = ?, max_lead_time_days = ?, updated_at = ? WHERE org_id = ? AND id = ?`,
      [n.title, n.description, n.category, n.department, n.quantity, n.unit, n.recurrence, n.specifications, n.neededBy, n.deliveryLocation ?? null, n.estimatedUnitPrice, n.budgetTotal, json.str(n.requiredCertifications), n.maxLeadTimeDays, now, ctx.orgId, id],
    );
    await db().run("UPDATE purchase_request_items SET name = ?, quantity = ?, unit = ?, specification = ? WHERE org_id = ? AND request_id = ?", [n.title, n.quantity, n.unit, n.specifications, ctx.orgId, id]);
    // A different value, a different title for approvers, or a rejected request being resubmitted: route again.
    const reroute = r.status === "rejected" || before !== value || (r.status === "pending_approval" && changed.includes("title"));
    let status = r.status;
    if (reroute) {
      if (r.status === "pending_approval") await supersedeApprovals(ctx.orgId, id, "purchase_request", ctx.userId, "Request edited; routed again");
      status = await routeRequest(ctx, id, r.reference, n.title, value);
    }
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "request.updated", entityType: "purchase_request", entityId: id, authorization: r.requester_id === ctx.userId ? "requester" : "permission:sourcing.manage", result: reroute ? `success; routed again (${status})` : "success", detail: { changed, valueBefore: before, valueAfter: value } });
    return { rerouted: reroute, status };
  });
}

// ---------------------------------------------------------------- Sourcing events

export interface EventRow {
  id: string;
  reference: string;
  request_id: string;
  title: string;
  status: string;
  rfq_text: string | null;
  response_due: string | null;
  awarded_supplier_id: string | null;
  created_at: string;
  request_reference: string;
  invited: number;
  responses: number;
}

export async function listEvents(ctx: Ctx, f: { status?: string } = {}): Promise<EventRow[]> {
  return db().all<EventRow>(
    `SELECT e.*, r.reference AS request_reference,
       (SELECT COUNT(*) FROM supplier_invitations i WHERE i.event_id = e.id) AS invited,
       (SELECT COUNT(*) FROM quotations q WHERE q.event_id = e.id) AS responses
     FROM sourcing_events e JOIN purchase_requests r ON r.id = e.request_id
     WHERE e.org_id = ? ${f.status ? "AND e.status = ?" : ""} ORDER BY e.created_at DESC`,
    f.status ? [ctx.orgId, f.status] : [ctx.orgId],
  );
}

export async function getEvent(ctx: Ctx, id: string) {
  const e = await db().get<EventRow>(
    `SELECT e.*, r.reference AS request_reference, 0 AS invited, 0 AS responses FROM sourcing_events e JOIN purchase_requests r ON r.id = e.request_id WHERE e.org_id = ? AND e.id = ?`,
    [ctx.orgId, id],
  );
  if (!e) throw new NotFoundError("Sourcing event");
  const { request } = await getRequest(ctx, e.request_id);
  const invitations = await db().all<{ id: string; supplier_id: string; supplier_name: string; status: string; sent_at: string | null; risk: string; to_address: string | null; delivery_error: string | null }>(
    "SELECT i.*, s.name AS supplier_name, s.risk FROM supplier_invitations i JOIN suppliers s ON s.id = i.supplier_id WHERE i.org_id = ? AND i.event_id = ? ORDER BY s.name",
    [ctx.orgId, id],
  );
  const quotations = await db().all<QuoteDbRow>(
    "SELECT q.*, s.name AS supplier_name, s.risk AS supplier_risk FROM quotations q JOIN suppliers s ON s.id = q.supplier_id WHERE q.org_id = ? AND q.event_id = ? ORDER BY q.received_at",
    [ctx.orgId, id],
  );
  return { event: e, request, invitations, quotations };
}

interface QuoteDbRow {
  id: string;
  supplier_id: string;
  supplier_name: string;
  supplier_risk: string;
  unit_price: number | null;
  quantity: number | null;
  shipping: number | null;
  taxes_fees: number | null;
  moq: number | null;
  payment_terms: string | null;
  delivery_days: number | null;
  warranty_months: number | null;
  certifications: string;
  conditions: string;
  source: string;
  flags: string;
  received_at: string;
}

export async function createEvent(ctx: Ctx, requestId: string): Promise<string> {
  assertCan(ctx, "sourcing.manage");
  const { request } = await getRequest(ctx, requestId);
  if (["pending_approval", "rejected", "cancelled", "closed"].includes(request.status)) {
    throw new ValidationError(request.status === "pending_approval" ? "This request is waiting for approval. Sourcing can start once it's approved." : `This request is ${request.status}, so it can't be sourced.`);
  }
  const id = newId("evt");
  const due = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  await db().tx(async () => {
    const reference = await nextReference(ctx.orgId, "SE", 301);
    await db().run("INSERT INTO sourcing_events (id, org_id, request_id, reference, title, status, response_due, created_at) VALUES (?,?,?,?,?,?,?,?)", [id, ctx.orgId, requestId, reference, request.title, "draft", due, new Date().toISOString()]);
    if (request.status === "approved" || request.status === "submitted") await db().run("UPDATE purchase_requests SET status = 'sourcing' WHERE org_id = ? AND id = ?", [ctx.orgId, requestId]);
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "sourcing.event_created", entityType: "sourcing_event", entityId: id, authorization: "permission:sourcing.manage", result: "success" });
  });
  return id;
}

export async function setInvitations(ctx: Ctx, eventId: string, supplierIds: string[]) {
  assertCan(ctx, "sourcing.manage");
  const { event } = await getEvent(ctx, eventId);
  if (!["draft", "rfq_issued", "collecting"].includes(event.status)) throw new ValidationError("Suppliers can only be added before evaluation starts.");
  const valid = (await db().all<{ id: string }>(`SELECT id FROM suppliers WHERE org_id = ? AND id IN (${supplierIds.map(() => "?").join(",") || "''"})`, [ctx.orgId, ...supplierIds])).map((r) => r.id);
  for (const sid of valid) {
    await db().run("INSERT INTO supplier_invitations (id, org_id, event_id, supplier_id, status, channel) VALUES (?,?,?,?,?,?) ON CONFLICT (event_id, supplier_id) DO NOTHING", [newId("inv"), ctx.orgId, eventId, sid, "selected", "email"]);
  }
  return valid.length;
}

export async function removeInvitation(ctx: Ctx, eventId: string, supplierId: string) {
  assertCan(ctx, "sourcing.manage");
  await db().run("DELETE FROM supplier_invitations WHERE org_id = ? AND event_id = ? AND supplier_id = ? AND status = 'selected'", [ctx.orgId, eventId, supplierId]);
}

export function buildRfqText(request: RequestRow & { certs: string[] }, orgName: string, due: string | null): string {
  const per = request.recurrence === "one_time" ? "" : ` per ${request.recurrence}`;
  return [
    `Request for quotation — ${request.title}`,
    ``,
    `${orgName} invites you to quote for the following requirement (reference ${request.reference}).`,
    ``,
    `Item: ${request.title}`,
    `Quantity: ${request.quantity.toLocaleString("en-US")} ${request.unit}${per}`,
    `Specifications: ${request.specifications || "See attached drawing."}`,
    request.needed_by ? `Required delivery by: ${request.needed_by}` : null,
    request.delivery_location ? `Delivery location: ${request.delivery_location}` : null,
    request.max_lead_time_days ? `Maximum lead time: ${request.max_lead_time_days} days` : null,
    request.certs.length ? `Required certifications: ${request.certs.join(", ")}` : null,
    ``,
    `Please include: unit price, total price, shipping, taxes and fees, minimum order quantity, payment terms, delivery lead time, warranty, certifications and any conditions.`,
    `Our standard terms are non-exclusive with no automatic renewal.`,
    due ? `Please respond by ${due}.` : null,
  ]
    .filter((l) => l !== null)
    .join("\n");
}

export async function generateRfq(ctx: Ctx, eventId: string): Promise<string> {
  assertCan(ctx, "sourcing.manage");
  const { event, request } = await getEvent(ctx, eventId);
  const text = buildRfqText(request, ctx.orgName, event.response_due);
  await db().run("UPDATE sourcing_events SET rfq_text = ? WHERE org_id = ? AND id = ?", [text, ctx.orgId, eventId]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "agent", agent: "Sourcing Agent" }, action: "sourcing.rfq_drafted", entityType: "sourcing_event", entityId: eventId, authorization: `requested by ${ctx.name}; level 1 draft`, result: "success" });
  return text;
}

/**
 * Sending is a human action with communications.send. Each invited supplier gets the RFQ
 * from the organization's connected mailbox; each invitation records whether it was
 * actually delivered to the provider, and why not if it wasn't.
 */
export async function issueRfq(ctx: Ctx, eventId: string) {
  assertCan(ctx, "communications.send");
  const { event, invitations } = await getEvent(ctx, eventId);
  if (!event.rfq_text) throw new ValidationError("Generate the RFQ before sending it.");
  const pending = invitations.filter((i) => i.status === "selected" || i.status === "send_failed");
  if (!pending.length) throw new ValidationError("Select at least one supplier to invite.");
  const policy = await getPolicy(ctx.orgId);
  if (policy.emergencyStop) throw new ValidationError("Emergency stop is active. Outbound messages are halted.");
  if (!policy.allowedChannels.includes("email")) throw new ValidationError("Email is not an authorized communication channel in your policy.");
  let sent = 0;
  const failures: string[] = [];
  for (const inv of pending) {
    const contact = await db().get<{ email: string | null }>("SELECT email FROM supplier_contacts WHERE org_id = ? AND supplier_id = ? AND email IS NOT NULL AND email <> '' ORDER BY verified DESC, created_at LIMIT 1", [ctx.orgId, inv.supplier_id]);
    const out = await sendEmail(ctx.orgId, { to: contact?.email ?? null, subject: `RFQ ${event.reference}: ${event.title}`, body: event.rfq_text });
    const now = new Date().toISOString();
    if (out.ok) {
      sent++;
      await db().run(
        "UPDATE supplier_invitations SET status = 'sent', delivery_status = 'sent', delivery_error = NULL, to_address = ?, connection_id = ?, provider_message_id = ?, provider_thread_id = ?, sent_at = ? WHERE org_id = ? AND id = ?",
        [contact!.email, out.connectionId, out.messageId, out.threadId, now, ctx.orgId, inv.id],
      );
      await addEvent(ctx.orgId, inv.supplier_id, "rfq", `RFQ ${event.reference} emailed`, `Sent from ${out.from} to ${contact!.email}.`, ctx.name, { type: "sourcing_event", id: eventId });
    } else {
      failures.push(`${inv.supplier_name ?? inv.supplier_id}: ${out.reason}`);
      await db().run("UPDATE supplier_invitations SET status = 'send_failed', delivery_status = 'failed', delivery_error = ?, to_address = ?, connection_id = ? WHERE org_id = ? AND id = ?", [out.reason, contact?.email ?? null, out.connectionId, ctx.orgId, inv.id]);
    }
  }
  if (sent) await db().run("UPDATE sourcing_events SET status = 'collecting' WHERE org_id = ? AND id = ? AND status = 'draft'", [ctx.orgId, eventId]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "sourcing.rfq_sent", entityType: "sourcing_event", entityId: eventId, authorization: "permission:communications.send", result: failures.length ? (sent ? "partial" : "failed") : "success", detail: { sent, failed: failures.length, failures } });
  return { sent, failed: failures.length, failures };
}

const finite = (msg: string) => z.coerce.number().refine((v) => Number.isFinite(v) && v < 1e12, msg);
export const QuoteInputSchema = z.object({
  supplierId: z.string().min(1, "Choose the supplier"),
  unitPrice: z.union([z.literal(""), finite("Enter a realistic unit price").refine((v) => v > 0, "The unit price must be greater than zero")]).optional(),
  quantity: z.union([z.literal(""), finite("Enter a realistic quantity").refine((v) => v > 0, "The quantity must be greater than zero")]).optional(),
  shipping: z.union([z.literal(""), finite("Enter a realistic freight amount").refine((v) => v >= 0, "Freight can't be negative")]).optional(),
  taxesFees: z.union([z.literal(""), finite("Enter a realistic amount for taxes and fees").refine((v) => v >= 0, "Taxes and fees can't be negative")]).optional(),
  moq: z.union([z.literal(""), z.coerce.number().int().min(0)]).optional(),
  paymentTerms: z.string().trim().max(40).optional(),
  deliveryDays: z.union([z.literal(""), z.coerce.number().int().min(0)]).optional(),
  warrantyMonths: z.union([z.literal(""), z.coerce.number().int().min(0)]).optional(),
  certifications: z.array(z.string()).default([]),
  conditions: z.string().trim().max(2000).default(""),
  rawText: z.string().max(20000).optional(),
}).refine((q) => (q.unitPrice !== undefined && q.unitPrice !== "") || (q.rawText ?? "").trim().length >= 20, { message: "Enter the unit price, or paste the supplier's quotation text.", path: ["unitPrice"] });

const nz = (v: number | "" | undefined) => (v === "" || v === undefined ? null : v);

/** Records a quotation; when raw supplier text is provided it is scanned as untrusted content. */
export async function recordQuotation(ctx: Ctx, eventId: string, input: unknown) {
  assertCan(ctx, "sourcing.manage");
  const parsed = QuoteInputSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const q = parsed.data;
  const { event } = await getEvent(ctx, eventId);
  if (event.status === "cancelled" || event.status === "awarded") throw new ValidationError(`This event is ${event.status}, so it can't take new proposals.`);
  if (!(await db().get("SELECT 1 FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, q.supplierId]))) throw new NotFoundError("Supplier");
  const late = Boolean(event.response_due && new Date().toISOString().slice(0, 10) > String(event.response_due).slice(0, 10));
  let extracted: Partial<Record<string, unknown>> = {};
  let source = "manual";
  const flags = q.rawText ? scanUntrustedText(q.rawText) : [];
  if (q.rawText && q.rawText.trim().length > 20) {
    extracted = await llm().extractQuote(q.rawText);
    source = `extracted:${llm().name}`;
  }
  const pick = <T,>(manual: T | null, key: string): T | null => (manual != null ? manual : ((extracted[key] as T | undefined) ?? null));
  const id = newId("quo");
  await db().tx(async () => {
    await db().run(
      `INSERT INTO quotations (id, org_id, event_id, supplier_id, unit_price, quantity, shipping, taxes_fees, moq, payment_terms, delivery_days, warranty_months, certifications, conditions, source, raw_text, flags, received_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id, ctx.orgId, eventId, q.supplierId,
        pick(nz(q.unitPrice), "unitPrice"), pick(nz(q.quantity), "quantity"), pick(nz(q.shipping), "shipping"), pick(nz(q.taxesFees), "taxesFees"),
        pick(nz(q.moq), "moq"), pick(q.paymentTerms || null, "paymentTerms"), pick(nz(q.deliveryDays), "deliveryDays"), pick(nz(q.warrantyMonths), "warrantyMonths"),
        json.str(q.certifications.length ? q.certifications : ((extracted.certifications as string[]) ?? [])),
        q.conditions || ((extracted.conditions as string) ?? ""), source, q.rawText ?? null, json.str(flags), new Date().toISOString(),
      ],
    );
    await db().run("UPDATE supplier_invitations SET status = 'responded' WHERE org_id = ? AND event_id = ? AND supplier_id = ?", [ctx.orgId, eventId, q.supplierId]);
    await db().run("UPDATE sourcing_events SET status = CASE WHEN status IN ('draft','rfq_issued') THEN 'collecting' ELSE status END WHERE org_id = ? AND id = ?", [ctx.orgId, eventId]);
    const notes = [late ? `Received after the response date (${String(event.response_due).slice(0, 10)}).` : "", flags.length ? `Security flags: ${flags.map((f) => f.code).join(", ")}` : ""].filter(Boolean).join(" ");
    await addEvent(ctx.orgId, q.supplierId, "quotation", late ? "Quotation recorded (late)" : "Quotation recorded", notes, ctx.name, { type: "sourcing_event", id: eventId });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "sourcing.quotation_recorded", entityType: "sourcing_event", entityId: eventId, authorization: "permission:sourcing.manage", result: flags.length ? "success (flagged)" : "success", detail: { source, late, flags: flags.map((f) => f.code) } });
  });
  return { id, flags, late };
}

/**
 * Moves an event between its working states. An awarded event is final. While an award waits for approval
 * the event can only be cancelled, which withdraws the award. A cancelled event can be reopened as a draft.
 */
export async function setEventStatus(ctx: Ctx, eventId: string, status: string) {
  assertCan(ctx, "sourcing.manage");
  if (!["draft", "collecting", "evaluating", "cancelled"].includes(status)) throw new ValidationError("Unknown status");
  await db().tx(async () => {
    const e = await db().get<{ status: string }>("SELECT status FROM sourcing_events WHERE org_id = ? AND id = ? FOR UPDATE", [ctx.orgId, eventId]);
    if (!e) throw new NotFoundError("Sourcing event");
    if (e.status === status) return;
    if (e.status === "awarded") throw new ValidationError("This event is awarded, so its status is final. Start a new event if you need to source again.");
    if (e.status === "cancelled" && status !== "draft") throw new ValidationError("A cancelled event can only be reopened as a draft.");
    const pendingAward = await db().get("SELECT 1 FROM approvals WHERE org_id = ? AND entity_id = ? AND kind = 'award' AND status = 'pending'", [ctx.orgId, eventId]);
    if (pendingAward && status !== "cancelled") throw new ValidationError("An award is waiting for approval. Wait for the decision, or cancel the event to withdraw it.");
    if (pendingAward) await supersedeApprovals(ctx.orgId, eventId, "award", ctx.userId, "Sourcing event cancelled");
    await db().run("UPDATE sourcing_events SET status = ? WHERE org_id = ? AND id = ?", [status, ctx.orgId, eventId]);
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "sourcing.status_changed", entityType: "sourcing_event", entityId: eventId, authorization: "permission:sourcing.manage", result: "success", detail: { from: e.status, status, awardWithdrawn: Boolean(pendingAward) } });
  });
}

export interface Comparison {
  eventId: string;
  rows: ComparedQuote[];
  summary: string;
  quantity: number;
  requirement: { maxLeadTimeDays: number | null; requiredCertifications: string[]; budgetTotal: number | null };
  /** Security flags on each supplier's proposal text (prompt injection, payment changes, pressure). */
  flags: Record<string, string[]>;
}

export async function compareEvent(ctx: Ctx, eventId: string): Promise<Comparison> {
  const { request, quotations } = await getEvent(ctx, eventId);
  const quantity = request.quantity;
  const inputs: QuoteInput[] = quotations.map((q) => ({
    id: q.id,
    supplierId: q.supplier_id,
    supplierName: q.supplier_name,
    supplierRisk: q.supplier_risk,
    unitPrice: q.unit_price,
    quantity: q.quantity,
    shipping: q.shipping,
    taxesFees: q.taxes_fees,
    moq: q.moq,
    paymentTerms: q.payment_terms,
    deliveryDays: q.delivery_days,
    warrantyMonths: q.warranty_months,
    certifications: json.parse<string[]>(q.certifications, []),
    conditions: q.conditions,
  }));
  const requirement = { maxLeadTimeDays: request.max_lead_time_days, requiredCertifications: request.certs, budgetTotal: request.budget_total };
  const rows = compareQuotes(inputs, { quantity, ...requirement });
  const flags: Record<string, string[]> = {};
  for (const q of quotations) {
    const codes = json.parse<{ code: string }[]>(q.flags, []).map((f) => f.code);
    if (codes.length) flags[q.supplier_id] = [...new Set([...(flags[q.supplier_id] ?? []), ...codes])];
  }
  return { eventId, rows, summary: comparisonSummary(rows), quantity, requirement, flags };
}

/** Award creates an approval; it is not a commitment until approved. */
export async function requestAward(ctx: Ctx, eventId: string, supplierId: string, note: string) {
  assertCan(ctx, "sourcing.manage");
  const { event, request } = await getEvent(ctx, eventId);
  if (event.status === "cancelled" || event.status === "awarded") throw new ValidationError(`This event is ${event.status}, so it can't be awarded again.`);
  const cmp = await compareEvent(ctx, eventId);
  const row = cmp.rows.find((r) => r.supplierId === supplierId);
  if (!row) throw new ValidationError("That supplier has not submitted a proposal for this event.");
  const top = cmp.rows.find((r) => r.rank === 1);
  const justification = note.trim() || (top && top.supplierId !== supplierId ? "" : "Ranked first in the comparison.");
  if (top && top.supplierId !== supplierId && note.trim().length < 10) throw new ValidationError("Explain why you are not awarding the top-ranked proposal.");
  if (cmp.flags[supplierId]?.length && note.trim().length < 10) throw new ValidationError(`${row.supplierName}'s proposal was flagged (${cmp.flags[supplierId].join(", ").replace(/_/g, " ")}). Explain why you trust it before awarding.`);
  await db().tx(async () => {
    // Lock the event so concurrent award requests can't each see "nothing pending" and all create one.
    const locked = await db().get<{ status: string }>("SELECT status FROM sourcing_events WHERE org_id = ? AND id = ? FOR UPDATE", [ctx.orgId, eventId]);
    if (!locked || locked.status === "cancelled" || locked.status === "awarded") throw new ValidationError("This event can't be awarded now. Refresh the page.");
    const existing = await db().get("SELECT 1 FROM approvals WHERE org_id = ? AND entity_id = ? AND kind = 'award' AND status = 'pending'", [ctx.orgId, eventId]);
    if (existing) throw new ValidationError("An award is already waiting for approval.");
    await createApproval({
      orgId: ctx.orgId, kind: "award", entityType: "sourcing_event", entityId: eventId,
      title: `Award ${event.reference} to ${row.supplierName}`,
      summary: `${request.title}. Landed cost ${row.landedCost != null ? `$${row.landedCost.toLocaleString("en-US")}` : "incomplete"}. ${justification}`,
      amount: row.landedCost, requiredPermission: "commitments.approve", requestedBy: ctx.userId, requesterUserId: ctx.userId, payload: { supplierId, eventId },
  });
  await db().run("UPDATE sourcing_events SET status = 'evaluating' WHERE org_id = ? AND id = ?", [ctx.orgId, eventId]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "sourcing.award_requested", entityType: "sourcing_event", entityId: eventId, authorization: "permission:sourcing.manage", result: "pending_approval", detail: { supplierId } });
  });
}
