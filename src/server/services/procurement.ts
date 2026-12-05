/**
 * Purchase requests, sourcing events (RFQs), quotations and proposal comparison.
 */
import { z } from "zod";
import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { findDuplicates, scanUntrustedText } from "@/server/domain/security";
import { compareQuotes, comparisonSummary, type ComparedQuote, type QuoteInput } from "@/server/domain/comparison";
import { llm } from "@/server/integrations/llm";
import { activeEmailProvider } from "@/server/integrations/email";
import { assertCan, type Ctx, NotFoundError, ValidationError } from "./context";
import { recordAudit } from "./audit";
import { addEvent } from "./suppliers";
import { getPolicy } from "./policies";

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
  required_certifications: string;
  max_lead_time_days: number | null;
  status: string;
  requester_id: string | null;
  requester_name: string | null;
  created_at: string;
}

export function listRequests(ctx: Ctx, f: { status?: string; q?: string } = {}): RequestRow[] {
  const rows = db().all<RequestRow>(
    `SELECT r.*, u.name AS requester_name FROM purchase_requests r LEFT JOIN users u ON u.id = r.requester_id WHERE r.org_id = ? ORDER BY r.created_at DESC`,
    [ctx.orgId],
  );
  const q = f.q?.toLowerCase();
  return rows.filter((r) => (!f.status || r.status === f.status) && (!q || `${r.reference} ${r.title} ${r.category} ${r.department}`.toLowerCase().includes(q)));
}

export function getRequest(ctx: Ctx, id: string) {
  const r = db().get<RequestRow>("SELECT r.*, u.name AS requester_name FROM purchase_requests r LEFT JOIN users u ON u.id = r.requester_id WHERE r.org_id = ? AND r.id = ?", [ctx.orgId, id]);
  if (!r) throw new NotFoundError("Purchase request");
  return {
    request: { ...r, certs: json.parse<string[]>(r.required_certifications, []) },
    items: db().all<{ id: string; name: string; quantity: number; unit: string; specification: string }>("SELECT * FROM purchase_request_items WHERE org_id = ? AND request_id = ?", [ctx.orgId, id]),
    events: db().all<{ id: string; reference: string; title: string; status: string; response_due: string | null }>("SELECT * FROM sourcing_events WHERE org_id = ? AND request_id = ? ORDER BY created_at DESC", [ctx.orgId, id]),
    negotiations: db().all<{ id: string; reference: string; status: string; supplier_name: string }>("SELECT n.id, n.reference, n.status, s.name AS supplier_name FROM negotiations n JOIN suppliers s ON s.id = n.supplier_id WHERE n.org_id = ? AND n.request_id = ?", [ctx.orgId, id]),
  };
}

export const RequestInput = z.object({
  title: z.string().trim().min(4, "Describe what you need in a few words").max(140),
  description: z.string().trim().max(2000).default(""),
  category: z.string().trim().min(2, "Choose a category"),
  department: z.string().trim().min(2, "Choose a department"),
  quantity: z.coerce.number().positive("Quantity must be greater than zero"),
  unit: z.string().trim().min(1).max(20),
  recurrence: z.enum(["one_time", "week", "month", "quarter", "year"]),
  specifications: z.string().trim().max(4000).default(""),
  neededBy: z.string().optional().transform((v) => v || null),
  deliveryLocation: z.string().trim().max(200).optional(),
  budgetTotal: z.union([z.literal(""), z.coerce.number().positive()]).optional().transform((v) => (v === "" || v == null ? null : v)),
  requiredCertifications: z.array(z.string()).default([]),
  maxLeadTimeDays: z.union([z.literal(""), z.coerce.number().int().positive()]).optional().transform((v) => (v === "" || v == null ? null : v)),
  confirmDuplicate: z.boolean().default(false),
});

export class DuplicateRequestError extends ValidationError {
  constructor(public duplicates: { id: string; title: string; reference: string }[]) {
    super(`This looks like a duplicate of ${duplicates.map((d) => d.reference).join(", ")}. Confirm to create it anyway.`);
  }
}

function nextRef(table: string, prefix: string, orgId: string, start: number): string {
  const row = db().get<{ ref: string | null }>(`SELECT reference AS ref FROM ${table} WHERE org_id = ? ORDER BY CAST(substr(reference, ${prefix.length + 2}) AS INTEGER) DESC LIMIT 1`, [orgId]);
  const n = row?.ref ? Number(row.ref.split("-")[1]) + 1 : start;
  return `${prefix}-${n}`;
}

export function createRequest(ctx: Ctx, input: unknown): string {
  assertCan(ctx, "requests.create");
  const parsed = RequestInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const r = parsed.data;
  const now = new Date().toISOString();
  const existing = db().all<{ id: string; title: string; reference: string; category: string; quantity: number; created_at: string }>(
    "SELECT id, title, reference, category, quantity, created_at FROM purchase_requests WHERE org_id = ? AND status NOT IN ('closed','cancelled')",
    [ctx.orgId],
  );
  const dups = findDuplicates({ title: r.title, category: r.category, quantity: r.quantity, createdAt: now }, existing.map((e) => ({ ...e, createdAt: e.created_at })), 30);
  if (dups.length && !r.confirmDuplicate) {
    recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "request.duplicate_detected", entityType: "purchase_request", entityId: null, authorization: "permission:requests.create", result: "blocked_pending_confirmation", detail: { duplicates: dups.map((d) => d.id) } });
    throw new DuplicateRequestError(dups.map((d) => ({ id: d.id!, title: d.title, reference: existing.find((e) => e.id === d.id)!.reference })));
  }
  const id = newId("pr");
  const reference = nextRef("purchase_requests", "PR", ctx.orgId, 1001);
  db().tx(() => {
    db().run(
      `INSERT INTO purchase_requests (id, org_id, reference, title, description, category, department, quantity, unit, recurrence, specifications, needed_by, delivery_location, budget_total, required_certifications, max_lead_time_days, status, requester_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, ctx.orgId, reference, r.title, r.description, r.category, r.department, r.quantity, r.unit, r.recurrence, r.specifications, r.neededBy, r.deliveryLocation ?? null, r.budgetTotal, json.str(r.requiredCertifications), r.maxLeadTimeDays, "submitted", ctx.userId, now],
    );
    db().run("INSERT INTO purchase_request_items (id, org_id, request_id, name, quantity, unit, specification) VALUES (?,?,?,?,?,?,?)", [newId("pri"), ctx.orgId, id, r.title, r.quantity, r.unit, r.specifications]);
    recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "request.created", entityType: "purchase_request", entityId: id, authorization: "permission:requests.create", result: dups.length ? "success (duplicate confirmed)" : "success", detail: { reference } });
  });
  return id;
}

export function setRequestStatus(ctx: Ctx, id: string, status: string) {
  assertCan(ctx, "requests.create");
  if (!["submitted", "sourcing", "negotiating", "awarded", "closed", "cancelled"].includes(status)) throw new ValidationError("Unknown status");
  const r = db().run("UPDATE purchase_requests SET status = ? WHERE org_id = ? AND id = ?", [status, ctx.orgId, id]);
  if (!r.changes) throw new NotFoundError("Purchase request");
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "request.status_changed", entityType: "purchase_request", entityId: id, authorization: "permission:requests.create", result: "success", detail: { status } });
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

export function listEvents(ctx: Ctx, f: { status?: string } = {}): EventRow[] {
  return db().all<EventRow>(
    `SELECT e.*, r.reference AS request_reference,
       (SELECT COUNT(*) FROM supplier_invitations i WHERE i.event_id = e.id) AS invited,
       (SELECT COUNT(*) FROM quotations q WHERE q.event_id = e.id) AS responses
     FROM sourcing_events e JOIN purchase_requests r ON r.id = e.request_id
     WHERE e.org_id = ? ${f.status ? "AND e.status = ?" : ""} ORDER BY e.created_at DESC`,
    f.status ? [ctx.orgId, f.status] : [ctx.orgId],
  );
}

export function getEvent(ctx: Ctx, id: string) {
  const e = db().get<EventRow>(
    `SELECT e.*, r.reference AS request_reference, 0 AS invited, 0 AS responses FROM sourcing_events e JOIN purchase_requests r ON r.id = e.request_id WHERE e.org_id = ? AND e.id = ?`,
    [ctx.orgId, id],
  );
  if (!e) throw new NotFoundError("Sourcing event");
  const { request } = getRequest(ctx, e.request_id);
  const invitations = db().all<{ id: string; supplier_id: string; supplier_name: string; status: string; sent_at: string | null; risk: string }>(
    "SELECT i.*, s.name AS supplier_name, s.risk FROM supplier_invitations i JOIN suppliers s ON s.id = i.supplier_id WHERE i.org_id = ? AND i.event_id = ? ORDER BY s.name",
    [ctx.orgId, id],
  );
  const quotations = db().all<QuoteDbRow>(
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

export function createEvent(ctx: Ctx, requestId: string): string {
  assertCan(ctx, "sourcing.manage");
  const { request } = getRequest(ctx, requestId);
  const id = newId("evt");
  const reference = nextRef("sourcing_events", "SE", ctx.orgId, 301);
  const due = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  db().tx(() => {
    db().run("INSERT INTO sourcing_events (id, org_id, request_id, reference, title, status, response_due, created_at) VALUES (?,?,?,?,?,?,?,?)", [id, ctx.orgId, requestId, reference, request.title, "draft", due, new Date().toISOString()]);
    if (request.status === "submitted") db().run("UPDATE purchase_requests SET status = 'sourcing' WHERE org_id = ? AND id = ?", [ctx.orgId, requestId]);
    recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "sourcing.event_created", entityType: "sourcing_event", entityId: id, authorization: "permission:sourcing.manage", result: "success" });
  });
  return id;
}

export function setInvitations(ctx: Ctx, eventId: string, supplierIds: string[]) {
  assertCan(ctx, "sourcing.manage");
  const { event } = getEvent(ctx, eventId);
  if (!["draft", "rfq_issued", "collecting"].includes(event.status)) throw new ValidationError("Suppliers can only be added before evaluation starts.");
  const valid = db().all<{ id: string }>(`SELECT id FROM suppliers WHERE org_id = ? AND id IN (${supplierIds.map(() => "?").join(",") || "''"})`, [ctx.orgId, ...supplierIds]).map((r) => r.id);
  for (const sid of valid) {
    db().run("INSERT OR IGNORE INTO supplier_invitations (id, org_id, event_id, supplier_id, status, channel) VALUES (?,?,?,?,?,?)", [newId("inv"), ctx.orgId, eventId, sid, "selected", "email"]);
  }
  return valid.length;
}

export function removeInvitation(ctx: Ctx, eventId: string, supplierId: string) {
  assertCan(ctx, "sourcing.manage");
  db().run("DELETE FROM supplier_invitations WHERE org_id = ? AND event_id = ? AND supplier_id = ? AND status = 'selected'", [ctx.orgId, eventId, supplierId]);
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

export function generateRfq(ctx: Ctx, eventId: string): string {
  assertCan(ctx, "sourcing.manage");
  const { event, request } = getEvent(ctx, eventId);
  const text = buildRfqText(request, ctx.orgName, event.response_due);
  db().run("UPDATE sourcing_events SET rfq_text = ? WHERE org_id = ? AND id = ?", [text, ctx.orgId, eventId]);
  recordAudit({ orgId: ctx.orgId, actor: { type: "agent", agent: "Sourcing Agent" }, action: "sourcing.rfq_drafted", entityType: "sourcing_event", entityId: eventId, authorization: `requested by ${ctx.name}; level 1 draft`, result: "success" });
  return text;
}

/** Sending is a human action with communications.send, routed through the email adapter. */
export async function issueRfq(ctx: Ctx, eventId: string) {
  assertCan(ctx, "communications.send");
  const { event, invitations } = getEvent(ctx, eventId);
  if (!event.rfq_text) throw new ValidationError("Generate the RFQ before sending it.");
  const pending = invitations.filter((i) => i.status === "selected");
  if (!pending.length) throw new ValidationError("Select at least one supplier to invite.");
  const policy = getPolicy(ctx.orgId);
  if (!policy.allowedChannels.includes("email")) throw new ValidationError("Email is not an authorized communication channel in your policy.");
  const provider = activeEmailProvider();
  const now = new Date().toISOString();
  const notes: string[] = [];
  for (const inv of pending) {
    const contact = db().get<{ email: string | null }>("SELECT email FROM supplier_contacts WHERE org_id = ? AND supplier_id = ? ORDER BY verified DESC LIMIT 1", [ctx.orgId, inv.supplier_id]);
    const res = await provider.send({ to: contact?.email ?? "unknown", subject: `RFQ ${event.reference}: ${event.title}`, body: event.rfq_text });
    if (!res.ok) throw new ValidationError(res.note);
    notes.push(res.note);
    db().run("UPDATE supplier_invitations SET status = 'sent', sent_at = ? WHERE org_id = ? AND id = ?", [now, ctx.orgId, inv.id]);
    addEvent(ctx.orgId, inv.supplier_id, "rfq", `RFQ ${event.reference} sent`, res.delivered ? "Delivered by email." : res.note, ctx.name, { type: "sourcing_event", id: eventId });
  }
  db().run("UPDATE sourcing_events SET status = 'collecting' WHERE org_id = ? AND id = ?", [ctx.orgId, eventId]);
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "sourcing.rfq_sent", entityType: "sourcing_event", entityId: eventId, authorization: "permission:communications.send", result: provider.key === "sandbox_email" ? "success (sandbox)" : "success", detail: { suppliers: pending.length, provider: provider.key } });
  return { sent: pending.length, sandbox: provider.key === "sandbox_email", note: notes[0] };
}

export const QuoteInputSchema = z.object({
  supplierId: z.string().min(1, "Choose the supplier"),
  unitPrice: z.union([z.literal(""), z.coerce.number().positive()]).optional(),
  quantity: z.union([z.literal(""), z.coerce.number().positive()]).optional(),
  shipping: z.union([z.literal(""), z.coerce.number().min(0)]).optional(),
  taxesFees: z.union([z.literal(""), z.coerce.number().min(0)]).optional(),
  moq: z.union([z.literal(""), z.coerce.number().int().min(0)]).optional(),
  paymentTerms: z.string().trim().max(40).optional(),
  deliveryDays: z.union([z.literal(""), z.coerce.number().int().min(0)]).optional(),
  warrantyMonths: z.union([z.literal(""), z.coerce.number().int().min(0)]).optional(),
  certifications: z.array(z.string()).default([]),
  conditions: z.string().trim().max(2000).default(""),
  rawText: z.string().max(20000).optional(),
});

const nz = (v: number | "" | undefined) => (v === "" || v === undefined ? null : v);

/** Records a quotation; when raw supplier text is provided it is scanned as untrusted content. */
export async function recordQuotation(ctx: Ctx, eventId: string, input: unknown) {
  assertCan(ctx, "sourcing.manage");
  const parsed = QuoteInputSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const q = parsed.data;
  getEvent(ctx, eventId);
  if (!db().get("SELECT 1 FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, q.supplierId])) throw new NotFoundError("Supplier");
  let extracted: Partial<Record<string, unknown>> = {};
  let source = "manual";
  const flags = q.rawText ? scanUntrustedText(q.rawText) : [];
  if (q.rawText && q.rawText.trim().length > 20) {
    extracted = await llm().extractQuote(q.rawText);
    source = `extracted:${llm().name}`;
  }
  const pick = <T,>(manual: T | null, key: string): T | null => (manual != null ? manual : ((extracted[key] as T | undefined) ?? null));
  const id = newId("quo");
  db().run(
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
  db().run("UPDATE supplier_invitations SET status = 'responded' WHERE org_id = ? AND event_id = ? AND supplier_id = ?", [ctx.orgId, eventId, q.supplierId]);
  db().run("UPDATE sourcing_events SET status = CASE WHEN status IN ('draft','rfq_issued') THEN 'collecting' ELSE status END WHERE org_id = ? AND id = ?", [ctx.orgId, eventId]);
  addEvent(ctx.orgId, q.supplierId, "quotation", "Quotation recorded", flags.length ? `Security flags: ${flags.map((f) => f.code).join(", ")}` : "", ctx.name, { type: "sourcing_event", id: eventId });
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "sourcing.quotation_recorded", entityType: "sourcing_event", entityId: eventId, authorization: "permission:sourcing.manage", result: flags.length ? "success (flagged)" : "success", detail: { source, flags: flags.map((f) => f.code) } });
  return { id, flags };
}

export function setEventStatus(ctx: Ctx, eventId: string, status: string) {
  assertCan(ctx, "sourcing.manage");
  if (!["draft", "collecting", "evaluating", "cancelled"].includes(status)) throw new ValidationError("Unknown status");
  db().run("UPDATE sourcing_events SET status = ? WHERE org_id = ? AND id = ?", [status, ctx.orgId, eventId]);
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "sourcing.status_changed", entityType: "sourcing_event", entityId: eventId, authorization: "permission:sourcing.manage", result: "success", detail: { status } });
}

export interface Comparison {
  eventId: string;
  rows: ComparedQuote[];
  summary: string;
  quantity: number;
  requirement: { maxLeadTimeDays: number | null; requiredCertifications: string[]; budgetTotal: number | null };
}

export function compareEvent(ctx: Ctx, eventId: string): Comparison {
  const { request, quotations } = getEvent(ctx, eventId);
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
  return { eventId, rows, summary: comparisonSummary(rows), quantity, requirement };
}

/** Award creates an approval; it is not a commitment until approved. */
export function requestAward(ctx: Ctx, eventId: string, supplierId: string, note: string) {
  assertCan(ctx, "sourcing.manage");
  const { event, request } = getEvent(ctx, eventId);
  const cmp = compareEvent(ctx, eventId);
  const row = cmp.rows.find((r) => r.supplierId === supplierId);
  if (!row) throw new ValidationError("That supplier has not submitted a proposal for this event.");
  const existing = db().get("SELECT 1 FROM approvals WHERE org_id = ? AND entity_id = ? AND kind = 'award' AND status = 'pending'", [ctx.orgId, eventId]);
  if (existing) throw new ValidationError("An award is already waiting for approval.");
  const top = cmp.rows.find((r) => r.rank === 1);
  const justification = note.trim() || (top && top.supplierId !== supplierId ? "" : "Ranked first in the comparison.");
  if (top && top.supplierId !== supplierId && note.trim().length < 10) throw new ValidationError("Explain why you are not awarding the top-ranked proposal.");
  db().run(
    `INSERT INTO approvals (id, org_id, kind, entity_type, entity_id, title, summary, amount, required_permission, requested_by, payload, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [newId("apr"), ctx.orgId, "award", "sourcing_event", eventId, `Award ${event.reference} to ${row.supplierName}`, `${request.title}. Landed cost ${row.landedCost != null ? `$${row.landedCost.toLocaleString("en-US")}` : "incomplete"}. ${justification}`, row.landedCost, "commitments.approve", ctx.userId, json.str({ supplierId, eventId }), new Date().toISOString()],
  );
  db().run("UPDATE sourcing_events SET status = 'evaluating' WHERE org_id = ? AND id = ?", [ctx.orgId, eventId]);
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "sourcing.award_requested", entityType: "sourcing_event", entityId: eventId, authorization: "permission:sourcing.manage", result: "pending_approval", detail: { supplierId } });
}
