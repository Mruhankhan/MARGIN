import { z } from "zod";
import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { round2 } from "@/shared/money";
import {
  annualUnits,
  proposeCounter,
  recommend,
  savingsVsBaseline,
  transition,
  type NegotiationSnapshot,
  type NegotiationStatus,
  type Recommendation,
} from "@/server/domain/negotiation";
import { authorize, contractValue, type CommercialTerms, type NegotiationLimits, type NegotiationMode, type Violation } from "@/server/domain/policy";
import { scanUntrustedText, senderVerified, type SecurityFlag } from "@/server/domain/security";
import { llm } from "@/server/integrations/llm";
import { sendEmail } from "./mail";
import { assertCan, can, type Ctx, ForbiddenError, NotFoundError, ValidationError } from "./context";
import { recordAudit } from "./audit";
import { notify, notifyPermission } from "./notifications";
import { getPolicy } from "./policies";
import { addEvent } from "./suppliers";
import { createApproval, supersedeApprovals } from "./approval-store";
import { nextSequence } from "@/server/db/sql";

export interface NegotiationRow {
  id: string;
  reference: string;
  supplier_id: string;
  supplier_name: string;
  request_id: string | null;
  quotation_id: string | null;
  objective: string;
  mode: NegotiationMode;
  mode_authorized_by: string | null;
  mode_authorized_by_name: string | null;
  mode_authorized_at: string | null;
  status: NegotiationStatus;
  baseline_price: number | null;
  initial_offer: number;
  target_price: number;
  max_price: number;
  quantity: number;
  quantity_period: string;
  required_payment_terms: string;
  max_contract_months: number;
  strategy: string;
  allowed_concessions: string;
  max_rounds: number;
  supplier_price: number | null;
  our_last_offer: number | null;
  supplier_terms: string;
  escalation_reasons: string;
  created_at: string;
  updated_at: string;
  thread_id: string | null;
  thread_connection_id: string | null;
}

export interface RoundRow {
  id: string;
  round_no: number;
  party: "us" | "supplier";
  price: number | null;
  terms: string;
  rationale: string;
  evidence: string;
  policy_check: string;
  created_at: string;
}

export interface MessageRow {
  id: string;
  round_id: string | null;
  direction: "outbound" | "inbound" | "internal";
  status: string;
  subject: string | null;
  body: string;
  author: string;
  sender_verified: number | null;
  security_flags: string;
  to_address: string | null;
  from_address: string | null;
  delivery_status: "not_sent" | "sent" | "failed" | "sent_manually";
  delivery_error: string | null;
  provider_thread_id: string | null;
  created_at: string;
  sent_at: string | null;
}

const NEG_SELECT = `SELECT n.*, s.name AS supplier_name, u.name AS mode_authorized_by_name FROM negotiations n
  JOIN suppliers s ON s.id = n.supplier_id LEFT JOIN users u ON u.id = n.mode_authorized_by`;

async function load(ctx: Ctx, id: string): Promise<NegotiationRow> {
  const n = await db().get<NegotiationRow>(`${NEG_SELECT} WHERE n.org_id = ? AND n.id = ?`, [ctx.orgId, id]);
  if (!n) throw new NotFoundError("Negotiation");
  return n;
}

async function rounds(ctx: Ctx, id: string): Promise<RoundRow[]> {
  return db().all<RoundRow>("SELECT * FROM negotiation_rounds WHERE org_id = ? AND negotiation_id = ? ORDER BY round_no", [ctx.orgId, id]);
}

export function snapshotOf(n: NegotiationRow, rs: RoundRow[]): NegotiationSnapshot {
  return {
    baselinePrice: n.baseline_price,
    initialOffer: n.initial_offer,
    targetPrice: n.target_price,
    maxPrice: n.max_price,
    quantity: n.quantity,
    quantityPeriod: n.quantity_period,
    supplierPrice: n.supplier_price,
    ourLastOffer: n.our_last_offer,
    roundsUsed: rs.filter((r) => r.party === "us").length,
    maxRounds: n.max_rounds,
    supplierHistory: rs.filter((r) => r.party === "supplier" && r.price != null).map((r) => r.price!),
    supplierTerms: json.parse<CommercialTerms>(n.supplier_terms, {}),
  };
}

export function limitsOf(n: NegotiationRow, rs: RoundRow[]): NegotiationLimits {
  return {
    targetPrice: n.target_price,
    maxPrice: n.max_price,
    requiredPaymentTerms: n.required_payment_terms,
    maxContractMonths: n.max_contract_months,
    mode: n.mode,
    modeAuthorized: Boolean(n.mode_authorized_by),
    maxRounds: n.max_rounds,
    roundsUsed: rs.filter((r) => r.party === "us").length,
  };
}

async function setStatus(ctx: Ctx, n: NegotiationRow, event: Parameters<typeof transition>[1], extra: Record<string, string | number | null> = {}): Promise<NegotiationStatus> {
  const next = transition(n.status, event);
  const sets = ["status = ?", "updated_at = ?", ...Object.keys(extra).map((k) => `${k} = ?`)];
  await db().run(`UPDATE negotiations SET ${sets.join(", ")} WHERE org_id = ? AND id = ?`, [next, new Date().toISOString(), ...Object.values(extra), ctx.orgId, n.id]);
  n.status = next;
  return next;
}

export async function listNegotiations(ctx: Ctx, f: { status?: string } = {}) {
  const rows = await db().all<NegotiationRow>(`${NEG_SELECT} WHERE n.org_id = ? ORDER BY n.updated_at DESC`, [ctx.orgId]);
  return rows
    .filter((r) => !f.status || r.status === f.status || (f.status === "open" && !["closed", "cancelled", "approved"].includes(r.status)))
    .map((r) => ({ ...r, potentialSavings: savingsVsBaseline({ baselinePrice: r.baseline_price, quantity: r.quantity, quantityPeriod: r.quantity_period }, r.supplier_price) }));
}

export async function getNegotiation(ctx: Ctx, id: string) {
  const n = await load(ctx, id);
  const rs = await rounds(ctx, id);
  const policy = await getPolicy(ctx.orgId);
  const snap = snapshotOf(n, rs);
  const limits = limitsOf(n, rs);
  const terminal = ["approved", "closed", "cancelled"].includes(n.status);
  const recommendation: Recommendation | null = terminal ? null : recommend(snap, policy, limits);
  const supplier = (await db().get<{ id: string; name: string; risk: string; status: string; website: string | null; city: string | null; country: string | null; payment_hold: number; lead_time_days: number | null }>(
    "SELECT * FROM suppliers WHERE org_id = ? AND id = ?",
    [ctx.orgId, n.supplier_id],
  ))!;
  const certs = await db().all<{ name: string; provenance: string }>("SELECT name, provenance FROM supplier_certifications WHERE org_id = ? AND supplier_id = ?", [ctx.orgId, n.supplier_id]);
  const request = n.request_id ? (await db().get<{ id: string; reference: string; title: string; specifications: string; needed_by: string | null; budget_total: number | null }>("SELECT * FROM purchase_requests WHERE org_id = ? AND id = ?", [ctx.orgId, n.request_id])) : null;
  const messages = await db().all<MessageRow>("SELECT * FROM negotiation_messages WHERE org_id = ? AND negotiation_id = ? ORDER BY created_at", [ctx.orgId, id]);
  const approvals = await db().all<{ id: string; kind: string; title: string; status: string; created_at: string }>("SELECT id, kind, title, status, created_at FROM approvals WHERE org_id = ? AND entity_id = ? ORDER BY created_at DESC", [ctx.orgId, id]);
  const contract = await db().get<{ id: string; reference: string; title: string; status: string }>("SELECT id, reference, title, status FROM contracts WHERE org_id = ? AND negotiation_id = ?", [ctx.orgId, id]);
  const units = annualUnits(snap);
  const pattern = await db().get<{ title: string; detail: string }>("SELECT title, detail FROM relationship_events WHERE org_id = ? AND supplier_id = ? AND kind = 'pattern' ORDER BY occurred_at DESC LIMIT 1", [ctx.orgId, n.supplier_id]);
  return {
    negotiation: n,
    supplier,
    certifications: certs,
    request,
    rounds: rs,
    messages,
    approvals,
    contract,
    policy,
    limits,
    recommendation,
    escalationReasons: json.parse<Violation[]>(n.escalation_reasons, []),
    supplierTerms: snap.supplierTerms,
    allowedConcessions: json.parse<string[]>(n.allowed_concessions, []),
    pattern,
    metrics: {
      annualUnits: units,
      currentSavings: savingsVsBaseline(snap, n.supplier_price),
      targetSavings: savingsVsBaseline(snap, n.target_price),
      remainingAuthorityPerUnit: round2(n.max_price - (n.our_last_offer ?? n.target_price)),
      remainingAuthorityAnnual: round2((n.max_price - (n.our_last_offer ?? n.target_price)) * units),
      gapToTarget: n.supplier_price != null ? round2(n.supplier_price - n.target_price) : null,
      withinAuthority: n.supplier_price != null ? n.supplier_price <= n.max_price : null,
      annualValueAtSupplierPrice: n.supplier_price != null ? round2(n.supplier_price * units) : null,
    },
  };
}

export const NegotiationInput = z
  .object({
    supplierId: z.string().min(1, "Choose a supplier"),
    requestId: z.string().optional().transform((v) => v || null),
    objective: z.string().trim().min(10, "Describe the objective in a sentence").max(500),
    mode: z.enum(["copilot", "assisted", "delegated"]),
    baselinePrice: z.union([z.literal(""), z.coerce.number().positive()]).optional().transform((v) => (v === "" || v == null ? null : v)),
    initialOffer: z.coerce.number().positive("Enter the supplier's current offer"),
    targetPrice: z.coerce.number().positive("Enter a target price"),
    maxPrice: z.coerce.number().positive("Enter the maximum authorized price"),
    quantity: z.coerce.number().positive("Enter a quantity"),
    quantityPeriod: z.enum(["week", "month", "quarter", "year"]),
    requiredPaymentTerms: z.string().regex(/^Net \d{1,3}$/, "Use the form Net 30"),
    maxContractMonths: z.coerce.number().int().min(1).max(60),
    maxRounds: z.coerce.number().int().min(1).max(10).default(5),
    strategy: z.string().trim().max(2000).default(""),
    allowedConcessions: z.array(z.string().trim().min(2)).default([]),
  })
  .refine((v) => v.targetPrice <= v.maxPrice, { message: "Target price must not exceed the maximum price.", path: ["targetPrice"] });

export async function createNegotiation(ctx: Ctx, input: unknown): Promise<string> {
  assertCan(ctx, "negotiations.manage");
  const parsed = NegotiationInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const v = parsed.data;
  const policy = await getPolicy(ctx.orgId);
  if (policy.maxUnitPrice != null && v.maxPrice > policy.maxUnitPrice) throw new ValidationError(`Maximum price exceeds the organization ceiling of $${policy.maxUnitPrice}.`);
  if (v.maxContractMonths > policy.maxContractMonths) throw new ValidationError(`Contract duration cannot exceed the ${policy.maxContractMonths}-month policy maximum.`);
  if (!(await db().get("SELECT 1 FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, v.supplierId]))) throw new NotFoundError("Supplier");
  if (v.mode === "delegated" && !can(ctx, "negotiations.delegate")) throw new ForbiddenError("Only users who can authorize delegation may create a Delegated negotiation.");
  const total = contractValue({ unitPrice: v.maxPrice, quantity: v.quantity, period: v.quantityPeriod, contractMonths: v.maxContractMonths });
  if (total != null && total > policy.maxContractValue) throw new ValidationError(`At the maximum price this contract would be worth $${Math.round(total).toLocaleString("en-US")}, above the $${policy.maxContractValue.toLocaleString("en-US")} policy limit.`);
  const id = newId("neg");
  const ref = await nextSequence(ctx.orgId, "N", 101);
  const now = new Date().toISOString();
  await db().tx(async () => {
    await db().run(
      `INSERT INTO negotiations (id, org_id, reference, supplier_id, request_id, objective, mode, mode_authorized_by, mode_authorized_at, status, baseline_price, initial_offer, target_price, max_price, quantity, quantity_period, required_payment_terms, max_contract_months, strategy, allowed_concessions, max_rounds, supplier_price, supplier_terms, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, ctx.orgId, `NEG-${ref}`, v.supplierId, v.requestId, v.objective, v.mode, ctx.userId, now, "draft", v.baselinePrice, v.initialOffer, v.targetPrice, v.maxPrice, v.quantity, v.quantityPeriod, v.requiredPaymentTerms, v.maxContractMonths, v.strategy, json.str(v.allowedConcessions), v.maxRounds, v.initialOffer, json.str({ paymentTerms: null }), ctx.userId, now, now],
    );
    await db().run("INSERT INTO negotiation_rounds (id, org_id, negotiation_id, round_no, party, price, terms, rationale, created_at) VALUES (?,?,?,?,?,?,?,?,?)", [newId("rnd"), ctx.orgId, id, 1, "supplier", v.initialOffer, "{}", "Supplier's starting position.", now]);
    if (v.requestId) await db().run("UPDATE purchase_requests SET status = 'negotiating' WHERE org_id = ? AND id = ?", [ctx.orgId, v.requestId]);
    await addEvent(ctx.orgId, v.supplierId, "negotiation", `Negotiation NEG-${ref} opened`, v.objective, ctx.name, { type: "negotiation", id });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "negotiation.created", entityType: "negotiation", entityId: id, authorization: v.mode === "delegated" ? "permission:negotiations.delegate" : "permission:negotiations.manage", result: "success", detail: { mode: v.mode, target: v.targetPrice, max: v.maxPrice } });
  });
  return id;
}

export async function changeMode(ctx: Ctx, id: string, mode: NegotiationMode) {
  assertCan(ctx, mode === "delegated" ? "negotiations.delegate" : "negotiations.manage");
  const n = await load(ctx, id);
  if (["approved", "closed", "cancelled"].includes(n.status)) throw new ValidationError("This negotiation is finished.");
  await db().run("UPDATE negotiations SET mode = ?, mode_authorized_by = ?, mode_authorized_at = ?, updated_at = ? WHERE org_id = ? AND id = ?", [mode, ctx.userId, new Date().toISOString(), new Date().toISOString(), ctx.orgId, id]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "negotiation.mode_authorized", entityType: "negotiation", entityId: id, authorization: `permission:${mode === "delegated" ? "negotiations.delegate" : "negotiations.manage"}`, result: "success", detail: { from: n.mode, to: mode } });
}

export async function startNegotiation(ctx: Ctx, id: string) {
  assertCan(ctx, "negotiations.manage");
  const n = await load(ctx, id);
  await setStatus(ctx, n, "start");
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "negotiation.started", entityType: "negotiation", entityId: id, authorization: "permission:negotiations.manage", result: "success" });
}

/**
 * The Negotiation Agent prepares the next counteroffer. The price comes from the
 * deterministic strategy (or a person, within limits); the policy engine decides
 * whether it may be sent now, needs approval, or is blocked.
 */
export async function prepareCounter(ctx: Ctx, id: string, opts: { price?: number; rejectTerms?: string[] } = {}) {
  assertCan(ctx, "negotiations.manage");
  const n = await load(ctx, id);
  if (n.status === "draft") await setStatus(ctx, n, "start");
  if (n.status !== "active") throw new ValidationError(`A counteroffer can only be prepared while the negotiation is active (currently ${n.status.replace(/_/g, " ")}).`);
  const rs = await rounds(ctx, id);
  const snap = snapshotOf(n, rs);
  const limits = limitsOf(n, rs);
  const policy = await getPolicy(ctx.orgId);
  const auto = proposeCounter(snap);
  const price = round2(opts.price ?? auto.price);
  const terms: CommercialTerms = {
    unitPrice: price,
    quantity: n.quantity,
    period: n.quantity_period,
    paymentTerms: n.required_payment_terms,
    contractMonths: Math.min(n.max_contract_months, snap.supplierTerms.contractMonths ?? n.max_contract_months),
    exclusivity: false,
    autoRenewal: false,
  };
  const decision = authorize({ action: "counteroffer", actor: { type: "agent", id: "negotiation" }, policy, terms, limits, channel: "email" });
  if (!decision.allowed) {
    await recordAudit({ orgId: ctx.orgId, actor: { type: "agent", agent: "Negotiation Agent" }, action: "negotiation.counter_blocked", entityType: "negotiation", entityId: id, authorization: "policy engine", result: "blocked", detail: { price, violations: decision.violations } });
    throw new ValidationError(decision.violations.map((v) => v.message).join(" "));
  }
  const rationale = opts.price != null ? `Counter set by ${ctx.name} within authorized limits.` : auto.rationale;
  const roundId = newId("rnd");
  const now = new Date().toISOString();
  const rejectTerms = opts.rejectTerms ?? [];
  const body = await llm().draftMessage({
    supplierName: n.supplier_name,
    item: n.objective,
    price,
    quantity: n.quantity,
    period: n.quantity_period,
    paymentTerms: n.required_payment_terms,
    contractMonths: terms.contractMonths!,
    rejectTerms,
    evidence: auto.evidence,
    tone: snap.ourLastOffer == null ? "opening" : snap.roundsUsed + 1 >= n.max_rounds ? "final" : "counter",
  });
  const messageId = newId("msg");
  const needsApproval = decision.requiresApproval;
  await db().tx(async () => {
    await db().run(
      "INSERT INTO negotiation_rounds (id, org_id, negotiation_id, round_no, party, price, terms, rationale, evidence, policy_check, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      [roundId, ctx.orgId, id, rs.length + 1, "us", price, json.str(terms), rationale, json.str(auto.evidence), json.str(decision), now],
    );
    await db().run(
      "INSERT INTO negotiation_messages (id, org_id, negotiation_id, round_id, direction, status, subject, body, author, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [messageId, ctx.orgId, id, roundId, "outbound", needsApproval ? "pending_approval" : "draft", `RE: ${n.reference} — counterproposal`, body, `Negotiation Agent (${llm().name === "anthropic" ? "Claude draft" : "rules-based draft"})`, now],
    );
    await db().run("UPDATE negotiations SET our_last_offer = ?, updated_at = ? WHERE org_id = ? AND id = ?", [price, now, ctx.orgId, id]);
    await recordAudit({ orgId: ctx.orgId, actor: { type: "agent", agent: "Negotiation Agent" }, action: "negotiation.counter_prepared", entityType: "negotiation", entityId: id, authorization: `requested by ${ctx.name}; policy: ${needsApproval ? "approval required" : "allowed within delegated limits"}`, result: needsApproval ? "pending_approval" : "ready", detail: { price, reasons: decision.reasons } });
    if (needsApproval) {
      await createApproval({
        orgId: ctx.orgId,
        kind: "send_message",
        entityType: "negotiation",
        entityId: id,
        title: `Send counteroffer to ${n.supplier_name} at $${price.toFixed(2)}`,
        summary: `${decision.reasons.join(" ")} Within limits: target $${n.target_price.toFixed(2)}, max $${n.max_price.toFixed(2)}.`,
        amount: round2(price * annualUnits(snap)),
        requiredPermission: "communications.send",
        requestedBy: "Negotiation Agent",
        requesterUserId: ctx.userId,
        payload: { messageId, price, requestedByUser: ctx.userId },
      });
      await setStatus(ctx, n, "request_send_approval");
    }
  });
  const send = needsApproval ? null : await sendMessage(ctx, id, messageId, { type: "agent", agent: "Negotiation Agent" }, `delegated within limits (authorized by ${n.mode_authorized_by_name ?? "unknown"})`);
  return { price, needsApproval, messageId, reasons: decision.reasons, send };
}

/** The address supplier email goes to: a verified contact first, then any contact with an email. */
async function supplierAddress(orgId: string, supplierId: string): Promise<string | null> {
  const c = await db().get<{ email: string }>(
    "SELECT email FROM supplier_contacts WHERE org_id = ? AND supplier_id = ? AND email IS NOT NULL AND email <> '' ORDER BY verified DESC, created_at LIMIT 1",
    [orgId, supplierId],
  );
  return c?.email ?? null;
}

export type SendResult = { sent: true; from: string; to: string } | { sent: false; reason: string };

/**
 * Sends an approved (or delegated, within limits) outbound message from the organization's
 * connected mailbox. Delivery problems don't throw: the message records exactly what
 * happened (sent or failed, with the provider's reason) and people are told.
 */
export async function sendMessage(ctx: Ctx, negotiationId: string, messageId: string, actor: { type: "agent"; agent: string } | { type: "user"; ctx: Ctx }, authorization: string): Promise<SendResult> {
  const n = await load(ctx, negotiationId);
  const m = await db().get<MessageRow>("SELECT * FROM negotiation_messages WHERE org_id = ? AND id = ? AND negotiation_id = ?", [ctx.orgId, messageId, negotiationId]);
  if (!m || m.direction !== "outbound") throw new NotFoundError("Message");
  if (m.delivery_status === "sent") throw new ValidationError("This message has already been sent.");
  if (m.status === "rejected") throw new ValidationError("This draft was rejected and can't be sent.");
  const policy = await getPolicy(ctx.orgId);
  if (policy.emergencyStop && actor.type === "agent") throw new ForbiddenError("Emergency stop is active. Outbound AI messages are halted.");
  if (!policy.allowedChannels.includes("email")) throw new ValidationError("Email is not an authorized channel in your policy, so nothing was sent.");
  const to = await supplierAddress(ctx.orgId, n.supplier_id);
  const out = await sendEmail(ctx.orgId, { to, subject: m.subject ?? n.reference, body: m.body, threadId: n.thread_id, connectionId: n.thread_connection_id });
  const now = new Date().toISOString();
  const by = actor.type === "agent" ? actor.agent : actor.ctx.name;
  if (!out.ok) {
    await db().run("UPDATE negotiation_messages SET status = 'send_failed', delivery_status = 'failed', delivery_error = ?, to_address = ?, connection_id = ? WHERE org_id = ? AND id = ?", [out.reason, to, out.connectionId, ctx.orgId, messageId]);
    await recordAudit({ orgId: ctx.orgId, actor, action: "message.send_failed", entityType: "negotiation", entityId: negotiationId, authorization, result: "failed", detail: { messageId, reason: out.reason } });
    await notifyPermission(ctx.orgId, "communications.send", { severity: "warning", title: `Message to ${n.supplier_name} was not sent`, body: out.reason, link: `/app/negotiations/${negotiationId}` });
    return { sent: false, reason: out.reason };
  }
  await db().tx(async () => {
    await db().run(
      "UPDATE negotiation_messages SET status = 'sent', delivery_status = 'sent', delivery_error = NULL, sent_at = ?, to_address = ?, from_address = ?, connection_id = ?, provider_message_id = ?, provider_thread_id = ? WHERE org_id = ? AND id = ?",
      [now, to, out.from, out.connectionId, out.messageId, out.threadId, ctx.orgId, messageId],
    );
    await db().run("UPDATE negotiations SET thread_id = COALESCE(thread_id, ?), thread_connection_id = COALESCE(thread_connection_id, ?), updated_at = ? WHERE org_id = ? AND id = ?", [out.threadId, out.connectionId, now, ctx.orgId, negotiationId]);
    const fresh = await load(ctx, negotiationId);
    if (fresh.status === "active" || fresh.status === "awaiting_approval") await setStatus(ctx, fresh, "send_counter");
    await addEvent(ctx.orgId, n.supplier_id, "negotiation", "Counteroffer emailed", `Sent from ${out.from} to ${to}.`, by, { type: "negotiation", id: negotiationId });
    await recordAudit({ orgId: ctx.orgId, actor, action: "message.sent", entityType: "negotiation", entityId: negotiationId, authorization, result: "success", detail: { messageId, from: out.from, to, providerMessageId: out.messageId } });
  });
  return { sent: true, from: out.from, to: to! };
}

/** A person retries a message whose approved send failed (for example after connecting a mailbox). */
export async function retrySend(ctx: Ctx, negotiationId: string, messageId: string): Promise<SendResult> {
  assertCan(ctx, "communications.send");
  const m = await db().get<{ status: string; delivery_status: string }>("SELECT status, delivery_status FROM negotiation_messages WHERE org_id = ? AND id = ? AND negotiation_id = ?", [ctx.orgId, messageId, negotiationId]);
  if (!m) throw new NotFoundError("Message");
  if (m.status !== "send_failed") throw new ValidationError("Only messages whose sending failed can be retried.");
  return sendMessage(ctx, negotiationId, messageId, { type: "user", ctx }, "permission:communications.send (retry of an approved message)");
}

/**
 * A person sent an approved message themselves (for example from their own email, because no mailbox is
 * connected). Margin records that honestly ("sent outside Margin by …") so the negotiation can continue.
 */
export async function markSentManually(ctx: Ctx, negotiationId: string, messageId: string) {
  assertCan(ctx, "communications.send");
  const n = await load(ctx, negotiationId);
  await db().tx(async () => {
    const m = await db().get<{ status: string; direction: string }>("SELECT status, direction FROM negotiation_messages WHERE org_id = ? AND id = ? AND negotiation_id = ? FOR UPDATE", [ctx.orgId, messageId, negotiationId]);
    if (!m || m.direction !== "outbound") throw new NotFoundError("Message");
    if (m.status !== "send_failed") throw new ValidationError("Only an approved message that Margin couldn't send can be marked as sent by you.");
    const now = new Date().toISOString();
    await db().run("UPDATE negotiation_messages SET status = 'sent', delivery_status = 'sent_manually', delivery_error = NULL, sent_at = ? WHERE org_id = ? AND id = ?", [now, ctx.orgId, messageId]);
    const fresh = await load(ctx, negotiationId);
    if (fresh.status === "active" || fresh.status === "awaiting_approval") await setStatus(ctx, fresh, "send_counter");
    await addEvent(ctx.orgId, n.supplier_id, "negotiation", "Counteroffer sent outside Margin", `${ctx.name} sent the approved message themselves.`, ctx.name, { type: "negotiation", id: negotiationId });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "message.sent_manually", entityType: "negotiation", entityId: negotiationId, authorization: "permission:communications.send", result: "success", detail: { messageId } });
  });
}

export const SupplierResponseInput = z.object({
  price: z.coerce.number().positive("Enter the supplier's price"),
  paymentTerms: z.string().trim().max(40).optional().transform((v) => v || null),
  contractMonths: z.union([z.literal(""), z.coerce.number().int().positive()]).optional().transform((v) => (v === "" || v == null ? null : v)),
  exclusivity: z.boolean().default(false),
  autoRenewal: z.boolean().default(false),
  message: z.string().max(20000).default(""),
  senderEmail: z.string().trim().max(200).optional(),
});

/** Records the supplier's response. The text is untrusted: scanned, never obeyed. */
export async function recordSupplierResponse(ctx: Ctx, id: string, input: unknown, opts: { inboundEmailId?: string } = {}) {
  assertCan(ctx, "negotiations.manage");
  const parsed = SupplierResponseInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const v = parsed.data;
  const n = await load(ctx, id);
  if (!["awaiting_supplier", "active"].includes(n.status)) throw new ValidationError(`A supplier response can't be recorded while the negotiation is ${n.status.replace(/_/g, " ")}.`);
  const supplier = (await db().get<{ website: string | null }>("SELECT website FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, n.supplier_id]))!;
  const verifiedEmails = (await db().all<{ email: string }>("SELECT email FROM supplier_contacts WHERE org_id = ? AND supplier_id = ? AND verified = 1 AND email IS NOT NULL", [ctx.orgId, n.supplier_id])).map((r) => r.email);
  const flags: SecurityFlag[] = scanUntrustedText(v.message);
  const senderOk = v.senderEmail ? senderVerified(v.senderEmail, supplier.website, verifiedEmails) : null;
  if (senderOk === false) flags.push({ code: "unverified_sender", message: `Sender ${v.senderEmail} does not match a verified contact or the supplier's domain.` });
  const prevTerms = json.parse<CommercialTerms>(n.supplier_terms, {});
  const terms: CommercialTerms = {
    paymentTerms: v.paymentTerms ?? prevTerms.paymentTerms ?? null,
    contractMonths: v.contractMonths ?? prevTerms.contractMonths ?? null,
    exclusivity: v.exclusivity,
    autoRenewal: v.autoRenewal,
  };
  const rs = await rounds(ctx, id);
  const now = new Date().toISOString();
  const roundId = newId("rnd");
  await db().tx(async () => {
    await db().run("INSERT INTO negotiation_rounds (id, org_id, negotiation_id, round_no, party, price, terms, rationale, created_at) VALUES (?,?,?,?,?,?,?,?,?)", [roundId, ctx.orgId, id, rs.length + 1, "supplier", v.price, json.str(terms), `Supplier position recorded by ${ctx.name}.`, now]);
    await db().run(
      "INSERT INTO negotiation_messages (id, org_id, negotiation_id, round_id, direction, status, subject, body, author, sender_verified, security_flags, from_address, inbound_email_id, created_at, sent_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [newId("msg"), ctx.orgId, id, roundId, "inbound", "received", `RE: ${n.reference}`, v.message || `Supplier quoted $${v.price.toFixed(2)}.`, v.senderEmail ?? `${n.supplier_name} (recorded by ${ctx.name})`, senderOk == null ? null : senderOk ? 1 : 0, json.str(flags), v.senderEmail ?? null, opts.inboundEmailId ?? null, now, now],
    );
    await db().run("UPDATE negotiations SET supplier_price = ?, supplier_terms = ?, updated_at = ? WHERE org_id = ? AND id = ?", [v.price, json.str(terms), now, ctx.orgId, id]);
    n.supplier_price = v.price;
    n.supplier_terms = json.str(terms);
    await setStatus(ctx, n, "supplier_responded");
    await addEvent(ctx.orgId, n.supplier_id, "negotiation", `Supplier responded at $${v.price.toFixed(2)}`, flags.length ? `Flags: ${flags.map((f) => f.code).join(", ")}` : "", ctx.name, { type: "negotiation", id });
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "negotiation.supplier_response_recorded", entityType: "negotiation", entityId: id, authorization: "permission:negotiations.manage", result: flags.length ? "success (flagged)" : "success", detail: { price: v.price, flags: flags.map((f) => f.code) } });
  });

  // Compliance & Policy Agent evaluates the new position.
  const fresh = await load(ctx, id);
  const rs2 = await rounds(ctx, id);
  const rec = recommend(snapshotOf(fresh, rs2), (await getPolicy(ctx.orgId)), limitsOf(fresh, rs2));
  const securityViolations: Violation[] = flags
    .filter((f) => f.code !== "urgency_pressure")
    .map((f) => ({ code: f.code, severity: "escalate" as const, message: f.message }));
  if (rec.kind === "escalate" || securityViolations.length) {
    await escalate(ctx, fresh, [...(rec.kind === "escalate" ? rec.violations : []), ...securityViolations], rec.summary);
  }
  return { recommendation: rec, flags };
}

async function escalate(ctx: Ctx, n: NegotiationRow, violations: Violation[], summary: string) {
  await setStatus(ctx, n, "escalate", { escalation_reasons: json.str(violations) });
  const annual = n.supplier_price != null ? round2(n.supplier_price * annualUnits({ quantity: n.quantity, quantityPeriod: n.quantity_period })) : null;
  await createApproval({
    orgId: ctx.orgId,
    kind: "policy_exception",
    entityType: "negotiation",
    entityId: n.id,
    title: `${n.supplier_name}: offer needs a decision`,
    summary: `${violations.map((v) => v.message).join(" ")} ${summary}`.trim(),
    amount: annual,
    requiredPermission: "commitments.approve",
    requestedBy: "Compliance & Policy Agent",
    requesterUserId: ctx.userId,
    payload: { violations },
  });
  await notify(ctx.orgId, { severity: "warning", title: `${n.reference} escalated`, body: violations.map((v) => v.message).join(" "), link: `/app/negotiations/${n.id}` });
  await recordAudit({ orgId: ctx.orgId, actor: { type: "agent", agent: "Compliance & Policy Agent" }, action: "negotiation.escalated", entityType: "negotiation", entityId: n.id, authorization: "policy engine", result: "escalated", detail: { violations: violations.map((v) => v.code) } });
}

/** A person asks to accept the supplier's current price. Creates a commitment approval. */
export async function requestAcceptance(ctx: Ctx, id: string) {
  assertCan(ctx, "negotiations.manage");
  const n = await load(ctx, id);
  if (n.supplier_price == null) throw new ValidationError("There is no supplier price to accept yet.");
  const policy = await getPolicy(ctx.orgId);
  const supplier = (await db().get<{ status: string; payment_hold: number }>("SELECT status, payment_hold FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, n.supplier_id]))!;
  const certs = (await db().all<{ name: string }>("SELECT name FROM supplier_certifications WHERE org_id = ? AND supplier_id = ?", [ctx.orgId, n.supplier_id])).map((c) => c.name);
  const rs = await rounds(ctx, id);
  const terms: CommercialTerms = { ...json.parse<CommercialTerms>(n.supplier_terms, {}), unitPrice: n.supplier_price, quantity: n.quantity, period: n.quantity_period };
  const decision = authorize({ action: "accept_offer", actor: { type: "agent", id: "negotiation" }, policy, terms, limits: limitsOf(n, rs), supplier: { status: supplier.status, certifications: certs, paymentHold: Boolean(supplier.payment_hold) } });
  if (!decision.allowed) {
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "negotiation.acceptance_blocked", entityType: "negotiation", entityId: id, authorization: "policy engine", result: "blocked", detail: { violations: decision.violations } });
    throw new ValidationError(decision.violations.map((v) => v.message).join(" "));
  }
  const prohibited = decision.violations.filter((v) => v.code.startsWith("prohibited_") || v.code === "payment_terms" || v.code === "duration_exceeds_max");
  if (prohibited.length) throw new ValidationError(`The current offer includes terms outside policy: ${prohibited.map((v) => v.message).join(" ")} Counter without them, or ask an approver for an exception.`);
  await setStatus(ctx, n, "reach_agreement");
  const value = contractValue({ ...terms, contractMonths: terms.contractMonths ?? n.max_contract_months });
  await createApproval({
    orgId: ctx.orgId,
    kind: "accept_offer",
    entityType: "negotiation",
    entityId: id,
    title: `Accept ${n.supplier_name} at $${n.supplier_price.toFixed(2)}/unit`,
    summary: `${n.quantity.toLocaleString("en-US")} units per ${n.quantity_period}. ${decision.reasons.join(" ")} ${decision.violations.map((v) => v.message).join(" ")}`.trim(),
    amount: value,
    requiredPermission: "commitments.approve",
    requestedBy: ctx.userId,
    requesterUserId: ctx.userId,
    payload: { price: n.supplier_price },
  });
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "negotiation.acceptance_requested", entityType: "negotiation", entityId: id, authorization: "permission:negotiations.manage", result: "pending_approval", detail: { price: n.supplier_price, value } });
}

/** Human decision on an escalation: counter without the prohibited terms, or cancel. */
export async function resolveEscalation(ctx: Ctx, id: string, action: "counter_without_terms" | "cancel", note = "") {
  assertCan(ctx, "negotiations.manage");
  const n = await load(ctx, id);
  if (n.status !== "escalated") throw new ValidationError("This negotiation is not escalated.");
  await supersedeApprovals(ctx.orgId, id, "policy_exception", ctx.userId, action === "cancel" ? "Negotiation cancelled." : "Resolved by countering without the prohibited terms.");
  if (action === "cancel") {
    await setStatus(ctx, n, "cancel");
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "negotiation.cancelled", entityType: "negotiation", entityId: id, authorization: "permission:negotiations.manage", result: "success", detail: { note } });
    return null;
  }
  const violations = json.parse<Violation[]>(n.escalation_reasons, []);
  const rejectTerms = violations
    .map((v) => (v.code === "prohibited_exclusivity" ? "exclusivity" : v.code === "prohibited_auto_renewal" ? "automatic renewal" : v.code === "payment_terms" ? "the proposed payment terms" : v.code === "duration_exceeds_max" ? "the proposed duration" : null))
    .filter((x): x is NonNullable<typeof x> => x !== null) as string[];
  await setStatus(ctx, n, "resolve_escalation", { escalation_reasons: "[]" });
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "negotiation.escalation_resolved", entityType: "negotiation", entityId: id, authorization: "permission:negotiations.manage", result: "success", detail: { action, rejectTerms, note } });
  const price = n.supplier_price != null ? Math.min(n.supplier_price, n.max_price) : undefined;
  return prepareCounter(ctx, id, { price, rejectTerms });
}

export async function cancelNegotiation(ctx: Ctx, id: string, reason: string) {
  assertCan(ctx, "negotiations.manage");
  const n = await load(ctx, id);
  await setStatus(ctx, n, "cancel");
  await supersedeApprovals(ctx.orgId, id, null, ctx.userId, "Negotiation cancelled.");
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "negotiation.cancelled", entityType: "negotiation", entityId: id, authorization: "permission:negotiations.manage", result: "success", detail: { reason } });
}

export async function addInternalNote(ctx: Ctx, id: string, text: string) {
  assertCan(ctx, "negotiations.manage");
  await load(ctx, id);
  if (text.trim().length < 2) throw new ValidationError("Write a note first.");
  await db().run("INSERT INTO negotiation_messages (id, org_id, negotiation_id, direction, status, body, author, created_at) VALUES (?,?,?,?,?,?,?,?)", [newId("msg"), ctx.orgId, id, "internal", "note", text.trim().slice(0, 4000), ctx.name, new Date().toISOString()]);
}

/** Internal helpers for the approvals service. */
export const negotiationInternals = { load, rounds, setStatus };
