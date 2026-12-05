import { z } from "zod";
import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { scoreSupplier, type Fact, type SupplierScore } from "@/server/domain/scoring";
import { paymentFingerprint } from "@/server/domain/security";
import { assertCan, type Ctx, NotFoundError, ValidationError } from "./context";
import { recordAudit } from "./audit";
import { notify } from "./notifications";
import { getPolicy } from "./policies";

export interface SupplierRow {
  id: string;
  name: string;
  description: string;
  website: string | null;
  city: string | null;
  country: string | null;
  region: string | null;
  industry: string | null;
  categories: string;
  status: string;
  risk: string;
  min_order_qty: number | null;
  lead_time_days: number | null;
  price_level: number | null;
  payment_hold: number;
  payment_details_changed_at: string | null;
  is_demo: number;
  created_at: string;
}

export interface SupplierListItem extends SupplierRow {
  categoryList: string[];
  certifications: string[];
  score: number | null;
  coverage: number;
  onTime: number | null;
  spend12m: number;
}

export interface SupplierFilters {
  q?: string;
  category?: string;
  region?: string;
  status?: string;
  risk?: string;
  certification?: string;
  maxLeadTime?: number;
  maxMoq?: number;
  minScore?: number;
  maxPrice?: number;
}

function factsFor(orgId: string, supplierId: string): Fact[] {
  return db()
    .all<{ factor: string; value: number; provenance: string; source: string; recorded_at: string }>(
      "SELECT factor, value, provenance, source, recorded_at FROM supplier_facts WHERE org_id = ? AND supplier_id = ?",
      [orgId, supplierId],
    )
    .map((f) => ({ factor: f.factor as Fact["factor"], value: f.value, provenance: f.provenance as Fact["provenance"], source: f.source, recordedAt: f.recorded_at }));
}

export function supplierScore(ctx: Ctx, supplierId: string): SupplierScore {
  return scoreSupplier(factsFor(ctx.orgId, supplierId), getPolicy(ctx.orgId).scoringWeights);
}

export function listSuppliers(ctx: Ctx, f: SupplierFilters = {}): SupplierListItem[] {
  assertCan(ctx, "suppliers.read");
  const rows = db().all<SupplierRow>("SELECT * FROM suppliers WHERE org_id = ? ORDER BY name", [ctx.orgId]);
  const certs = db().all<{ supplier_id: string; name: string }>("SELECT supplier_id, name FROM supplier_certifications WHERE org_id = ?", [ctx.orgId]);
  const spend = db().all<{ supplier_id: string; total: number }>(
    "SELECT supplier_id, SUM(total) total FROM purchase_orders WHERE org_id = ? AND ordered_on >= date('now','-365 days') GROUP BY supplier_id",
    [ctx.orgId],
  );
  const perf = db().all<{ supplier_id: string; on_time: number }>(
    `SELECT supplier_id, AVG(on_time_rate) on_time FROM (
       SELECT supplier_id, on_time_rate, ROW_NUMBER() OVER (PARTITION BY supplier_id ORDER BY period DESC) rn FROM supplier_performance_records WHERE org_id = ?
     ) WHERE rn <= 3 GROUP BY supplier_id`,
    [ctx.orgId],
  );
  const weights = getPolicy(ctx.orgId).scoringWeights;
  const items = rows.map((r) => {
    const s = scoreSupplier(factsFor(ctx.orgId, r.id), weights);
    return {
      ...r,
      categoryList: json.parse<string[]>(r.categories, []),
      certifications: certs.filter((c) => c.supplier_id === r.id).map((c) => c.name),
      score: s.total,
      coverage: s.coverage,
      onTime: perf.find((p) => p.supplier_id === r.id)?.on_time ?? null,
      spend12m: spend.find((p) => p.supplier_id === r.id)?.total ?? 0,
    };
  });
  const q = f.q?.toLowerCase().trim();
  return items.filter((s) => {
    if (q && !`${s.name} ${s.description} ${s.categoryList.join(" ")} ${s.city} ${s.country}`.toLowerCase().includes(q)) return false;
    if (f.category && !s.categoryList.includes(f.category)) return false;
    if (f.region && s.region !== f.region) return false;
    if (f.status && s.status !== f.status) return false;
    if (f.risk && s.risk !== f.risk) return false;
    if (f.certification && !s.certifications.includes(f.certification)) return false;
    if (f.maxLeadTime && (s.lead_time_days == null || s.lead_time_days > f.maxLeadTime)) return false;
    if (f.maxMoq && (s.min_order_qty == null || s.min_order_qty > f.maxMoq)) return false;
    if (f.minScore && (s.score == null || s.score < f.minScore)) return false;
    if (f.maxPrice && (s.price_level == null || s.price_level > f.maxPrice)) return false;
    return true;
  });
}

export function supplierFilterOptions(ctx: Ctx) {
  const rows = db().all<{ categories: string; region: string | null }>("SELECT categories, region FROM suppliers WHERE org_id = ?", [ctx.orgId]);
  const certs = db().all<{ name: string }>("SELECT DISTINCT name FROM supplier_certifications WHERE org_id = ? ORDER BY name", [ctx.orgId]);
  return {
    categories: [...new Set(rows.flatMap((r) => json.parse<string[]>(r.categories, [])))].sort(),
    regions: [...new Set(rows.map((r) => r.region).filter(Boolean) as string[])].sort(),
    certifications: certs.map((c) => c.name),
  };
}

export function getSupplier(ctx: Ctx, id: string) {
  assertCan(ctx, "suppliers.read");
  const s = db().get<SupplierRow>("SELECT * FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, id]);
  if (!s) throw new NotFoundError("Supplier");
  const o = ctx.orgId;
  return {
    supplier: { ...s, categoryList: json.parse<string[]>(s.categories, []) },
    contacts: db().all<{ id: string; name: string; email: string | null; phone: string | null; role: string | null; verified: number }>("SELECT * FROM supplier_contacts WHERE org_id = ? AND supplier_id = ?", [o, id]),
    products: db().all<{ id: string; name: string; category: string; list_price: number | null; unit: string; provenance: string }>("SELECT * FROM supplier_products WHERE org_id = ? AND supplier_id = ? ORDER BY name", [o, id]),
    certifications: db().all<{ id: string; name: string; expires_on: string | null; provenance: string; source: string | null }>("SELECT * FROM supplier_certifications WHERE org_id = ? AND supplier_id = ?", [o, id]),
    score: supplierScore(ctx, id),
    performance: db().all<{ period: string; on_time_rate: number; defect_rate: number; responsiveness_hours: number | null; orders: number }>("SELECT * FROM supplier_performance_records WHERE org_id = ? AND supplier_id = ? ORDER BY period", [o, id]),
    events: db().all<{ id: string; kind: string; title: string; detail: string; entity_type: string | null; entity_id: string | null; actor: string; occurred_at: string }>("SELECT * FROM relationship_events WHERE org_id = ? AND supplier_id = ? ORDER BY occurred_at DESC", [o, id]),
    orders: db().all<{ id: string; po_number: string; item: string; department: string; quantity: number; unit_price: number; total: number; ordered_on: string; status: string }>("SELECT * FROM purchase_orders WHERE org_id = ? AND supplier_id = ? ORDER BY ordered_on DESC", [o, id]),
    deliveries: db().all<{ promised_date: string; delivered_date: string | null; quantity: number; defects: number; po_id: string }>("SELECT * FROM deliveries WHERE org_id = ? AND supplier_id = ? ORDER BY promised_date DESC", [o, id]),
    quotations: db().all<{ id: string; event_id: string; unit_price: number | null; payment_terms: string | null; delivery_days: number | null; received_at: string; event_title: string }>(
      "SELECT q.*, e.title AS event_title FROM quotations q JOIN sourcing_events e ON e.id = q.event_id WHERE q.org_id = ? AND q.supplier_id = ? ORDER BY received_at DESC", [o, id]),
    negotiations: db().all<{ id: string; reference: string; objective: string; status: string; supplier_price: number | null; updated_at: string }>("SELECT * FROM negotiations WHERE org_id = ? AND supplier_id = ? ORDER BY updated_at DESC", [o, id]),
    contracts: db().all<{ id: string; reference: string; title: string; status: string; end_date: string | null; value: number | null }>("SELECT * FROM contracts WHERE org_id = ? AND supplier_id = ? ORDER BY end_date", [o, id]),
  };
}

export const SupplierInput = z.object({
  name: z.string().trim().min(2, "Enter the company name").max(120),
  description: z.string().trim().max(1000).default(""),
  website: z.string().trim().max(200).optional().transform((v) => (v ? (v.startsWith("http") ? v : `https://${v}`) : null)),
  city: z.string().trim().max(80).optional(),
  country: z.string().trim().max(80).optional(),
  region: z.enum(["North America", "Europe", "Asia Pacific", "Latin America", "Middle East & Africa"]).optional(),
  categories: z.array(z.string().trim().min(2)).min(1, "Choose at least one category"),
  status: z.enum(["prospect", "qualified", "approved", "preferred", "suspended"]).default("prospect"),
  minOrderQty: z.coerce.number().int().min(0).optional(),
  leadTimeDays: z.coerce.number().int().min(0).max(365).optional(),
  contactName: z.string().trim().max(80).optional(),
  contactEmail: z.string().trim().email("Enter a valid email").optional().or(z.literal("")),
});

export function createSupplier(ctx: Ctx, input: unknown): string {
  assertCan(ctx, "suppliers.manage");
  const parsed = SupplierInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const s = parsed.data;
  const dup = db().get<{ id: string }>("SELECT id FROM suppliers WHERE org_id = ? AND lower(name) = lower(?)", [ctx.orgId, s.name]);
  if (dup) throw new ValidationError(`A supplier named "${s.name}" already exists.`);
  const id = newId("sup");
  const now = new Date().toISOString();
  db().tx(() => {
    db().run(
      `INSERT INTO suppliers (id, org_id, name, description, website, city, country, region, categories, status, risk, min_order_qty, lead_time_days, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, ctx.orgId, s.name, s.description, s.website, s.city ?? null, s.country ?? null, s.region ?? null, json.str(s.categories), s.status, "unassessed", s.minOrderQty ?? null, s.leadTimeDays ?? null, now],
    );
    if (s.contactName || s.contactEmail) {
      db().run("INSERT INTO supplier_contacts (id, org_id, supplier_id, name, email, role, verified) VALUES (?,?,?,?,?,?,0)", [newId("con"), ctx.orgId, id, s.contactName || "Primary contact", s.contactEmail || null, "Primary contact"]);
    }
    db().run("INSERT INTO relationship_events (id, org_id, supplier_id, kind, title, detail, actor, occurred_at) VALUES (?,?,?,?,?,?,?,?)", [newId("rel"), ctx.orgId, id, "created", "Supplier record created", "Information entered manually; unverified until checked.", ctx.name, now]);
    recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.created", entityType: "supplier", entityId: id, authorization: "permission:suppliers.manage", result: "success" });
  });
  return id;
}

export function setSupplierStatus(ctx: Ctx, id: string, status: string) {
  assertCan(ctx, "suppliers.manage");
  if (!["prospect", "qualified", "approved", "preferred", "suspended"].includes(status)) throw new ValidationError("Unknown status");
  const r = db().run("UPDATE suppliers SET status = ? WHERE org_id = ? AND id = ?", [status, ctx.orgId, id]);
  if (!r.changes) throw new NotFoundError("Supplier");
  addEvent(ctx.orgId, id, "status", `Status changed to ${status}`, "", ctx.name);
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.status_changed", entityType: "supplier", entityId: id, authorization: "permission:suppliers.manage", result: "success", detail: { status } });
}

export function setSupplierRisk(ctx: Ctx, id: string, risk: string) {
  assertCan(ctx, "suppliers.manage");
  if (!["low", "medium", "high", "unassessed"].includes(risk)) throw new ValidationError("Unknown risk level");
  const r = db().run("UPDATE suppliers SET risk = ? WHERE org_id = ? AND id = ?", [risk, ctx.orgId, id]);
  if (!r.changes) throw new NotFoundError("Supplier");
  addEvent(ctx.orgId, id, "risk", `Risk classified ${risk}`, "", ctx.name);
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.risk_changed", entityType: "supplier", entityId: id, authorization: "permission:suppliers.manage", result: "success", detail: { risk } });
}

export function addEvent(orgId: string, supplierId: string, kind: string, title: string, detail: string, actor: string, entity?: { type: string; id: string }) {
  db().run(
    "INSERT INTO relationship_events (id, org_id, supplier_id, kind, title, detail, entity_type, entity_id, actor, occurred_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [newId("rel"), orgId, supplierId, kind, title, detail, entity?.type ?? null, entity?.id ?? null, actor, new Date().toISOString()],
  );
}

export function addSupplierNote(ctx: Ctx, supplierId: string, note: string) {
  assertCan(ctx, "suppliers.manage");
  const text = note.trim();
  if (text.length < 2) throw new ValidationError("Write a note first.");
  if (!db().get("SELECT 1 FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, supplierId])) throw new NotFoundError("Supplier");
  addEvent(ctx.orgId, supplierId, "note", text.slice(0, 80), text.slice(0, 2000), ctx.name);
}

/**
 * Payment-detail changes are a classic fraud vector. Any change places the supplier
 * on payment hold until a different user with the payment-details permission
 * verifies it out-of-band.
 */
export function updatePaymentDetails(ctx: Ctx, supplierId: string, details: { bankName: string; accountNumber: string; routing: string }) {
  assertCan(ctx, "suppliers.manage");
  if (!details.bankName.trim() || details.accountNumber.replace(/\s/g, "").length < 4 || details.routing.replace(/\s/g, "").length < 4) {
    throw new ValidationError("Enter the bank name, account number and routing number.");
  }
  const s = db().get<{ payment_details_fingerprint: string | null; name: string }>("SELECT payment_details_fingerprint, name FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, supplierId]);
  if (!s) throw new NotFoundError("Supplier");
  const fp = paymentFingerprint(details);
  if (fp === s.payment_details_fingerprint) return { changed: false };
  const changed = s.payment_details_fingerprint != null;
  const now = new Date().toISOString();
  // Only a fingerprint is stored; full bank details belong in the ERP / payment system.
  db().run("UPDATE suppliers SET payment_details_fingerprint = ?, payment_details_changed_at = ?, payment_hold = ? WHERE org_id = ? AND id = ?", [fp, now, changed ? 1 : 0, ctx.orgId, supplierId]);
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: changed ? "supplier.payment_details_changed" : "supplier.payment_details_recorded", entityType: "supplier", entityId: supplierId, authorization: "permission:suppliers.manage", result: changed ? "hold_applied" : "success", detail: { last4: details.accountNumber.slice(-4) } });
  if (changed) {
    addEvent(ctx.orgId, supplierId, "risk", "Payment details changed — payment hold applied", `Changed by ${ctx.name}. Verify by phone using a number already on file.`, "Compliance & Policy Agent");
    notify(ctx.orgId, { severity: "critical", title: `${s.name}: payment details changed`, body: "Payments and commitments are on hold until a second person verifies the change.", link: `/app/suppliers/${supplierId}` });
  }
  return { changed };
}

export function verifyPaymentDetails(ctx: Ctx, supplierId: string) {
  assertCan(ctx, "suppliers.payment_details");
  const last = db().get<{ actor_id: string }>("SELECT actor_id FROM audit_events WHERE org_id = ? AND entity_id = ? AND action = 'supplier.payment_details_changed' ORDER BY created_at DESC LIMIT 1", [ctx.orgId, supplierId]);
  if (last?.actor_id === ctx.userId) throw new ValidationError("A different person must verify payment details than the one who changed them.");
  const r = db().run("UPDATE suppliers SET payment_hold = 0 WHERE org_id = ? AND id = ?", [ctx.orgId, supplierId]);
  if (!r.changes) throw new NotFoundError("Supplier");
  addEvent(ctx.orgId, supplierId, "verification", "Payment details verified", `Verified by ${ctx.name}.`, ctx.name);
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.payment_details_verified", entityType: "supplier", entityId: supplierId, authorization: "permission:suppliers.payment_details", result: "success" });
}

export function verifyCertification(ctx: Ctx, certId: string) {
  assertCan(ctx, "suppliers.manage");
  const c = db().get<{ supplier_id: string; name: string }>("SELECT supplier_id, name FROM supplier_certifications WHERE org_id = ? AND id = ?", [ctx.orgId, certId]);
  if (!c) throw new NotFoundError("Certification");
  db().run("UPDATE supplier_certifications SET provenance = 'verified', source = ? WHERE org_id = ? AND id = ?", [`Certificate checked by ${ctx.name}`, ctx.orgId, certId]);
  addEvent(ctx.orgId, c.supplier_id, "verification", `${c.name} certificate verified`, "", ctx.name);
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.certification_verified", entityType: "supplier", entityId: c.supplier_id, authorization: "permission:suppliers.manage", result: "success", detail: { cert: c.name } });
}
