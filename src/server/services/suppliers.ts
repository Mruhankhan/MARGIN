import { z } from "zod";
import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { scoreSupplier, type Fact, type SupplierScore } from "@/server/domain/scoring";
import { paymentFingerprint } from "@/server/domain/security";
import { assertCan, type Ctx, NotFoundError, ValidationError, invalidInput, can, ForbiddenError } from "./context";
import { recordAudit } from "./audit";
import { notifyPermission } from "./notifications";
import { getPolicy } from "./policies";
import { dateOffset } from "@/server/db/sql";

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
  source: string;
  external_ref: string | null;
  archived_at: string | null;
  updated_at: string | null;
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
  includeArchived?: boolean;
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

async function factsFor(orgId: string, supplierId: string): Promise<Fact[]> {
  return (await db()
    .all<{ factor: string; value: number; provenance: string; source: string; recorded_at: string }>(
      "SELECT factor, value, provenance, source, recorded_at FROM supplier_facts WHERE org_id = ? AND supplier_id = ?",
      [orgId, supplierId],
    ))
    .map((f) => ({ factor: f.factor as Fact["factor"], value: f.value, provenance: f.provenance as Fact["provenance"], source: f.source, recordedAt: f.recorded_at }));
}

export async function supplierScore(ctx: Ctx, supplierId: string): Promise<SupplierScore> {
  return scoreSupplier((await factsFor(ctx.orgId, supplierId)), (await getPolicy(ctx.orgId)).scoringWeights);
}

export async function listSuppliers(ctx: Ctx, f: SupplierFilters = {}): Promise<SupplierListItem[]> {
  assertCan(ctx, "suppliers.read");
  const rows = await db().all<SupplierRow>(`SELECT * FROM suppliers WHERE org_id = ? ${f.includeArchived ? "" : "AND archived_at IS NULL"} ORDER BY name`, [ctx.orgId]);
  const certs = await db().all<{ supplier_id: string; name: string }>("SELECT supplier_id, name FROM supplier_certifications WHERE org_id = ?", [ctx.orgId]);
  const spend = await db().all<{ supplier_id: string; total: number }>(
    "SELECT supplier_id, SUM(total) total FROM purchase_orders WHERE org_id = ? AND status <> 'cancelled' AND ordered_on >= ?::date GROUP BY supplier_id",
    [ctx.orgId, dateOffset(-365)],
  );
  const perf = await db().all<{ supplier_id: string; on_time: number }>(
    `SELECT supplier_id, AVG(on_time_rate) on_time FROM (
       SELECT supplier_id, on_time_rate, ROW_NUMBER() OVER (PARTITION BY supplier_id ORDER BY period DESC) rn FROM supplier_performance_records WHERE org_id = ?
     ) recent WHERE rn <= 3 GROUP BY supplier_id`,
    [ctx.orgId],
  );
  const weights = (await getPolicy(ctx.orgId)).scoringWeights;
  // Every supplier's facts in one query, grouped here (one query per supplier was slow on long lists).
  const allFacts = await db().all<{ supplier_id: string; factor: string; value: number; provenance: string; source: string; recorded_at: string }>(
    "SELECT supplier_id, factor, value, provenance, source, recorded_at FROM supplier_facts WHERE org_id = ?",
    [ctx.orgId],
  );
  const factsBySupplier = new Map<string, Fact[]>();
  for (const f of allFacts) {
    const fact: Fact = { factor: f.factor as Fact["factor"], value: f.value, provenance: f.provenance as Fact["provenance"], source: f.source, recordedAt: f.recorded_at };
    const list = factsBySupplier.get(f.supplier_id);
    if (list) list.push(fact);
    else factsBySupplier.set(f.supplier_id, [fact]);
  }
  const certsBySupplier = new Map<string, string[]>();
  for (const c of certs) certsBySupplier.set(c.supplier_id, [...(certsBySupplier.get(c.supplier_id) ?? []), c.name]);
  const perfBySupplier = new Map(perf.map((p) => [p.supplier_id, p.on_time]));
  const spendBySupplier = new Map(spend.map((p) => [p.supplier_id, p.total]));
  const items = rows.map((r) => {
    const s = scoreSupplier(factsBySupplier.get(r.id) ?? [], weights);
    return {
      ...r,
      categoryList: json.parse<string[]>(r.categories, []),
      certifications: certsBySupplier.get(r.id) ?? [],
      score: s.total,
      coverage: s.coverage,
      onTime: perfBySupplier.get(r.id) ?? null,
      spend12m: spendBySupplier.get(r.id) ?? 0,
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

export async function supplierFilterOptions(ctx: Ctx) {
  const rows = await db().all<{ categories: string; region: string | null }>("SELECT categories, region FROM suppliers WHERE org_id = ?", [ctx.orgId]);
  const certs = await db().all<{ name: string }>("SELECT DISTINCT name FROM supplier_certifications WHERE org_id = ? ORDER BY name", [ctx.orgId]);
  return {
    categories: [...new Set(rows.flatMap((r) => json.parse<string[]>(r.categories, [])))].sort(),
    regions: [...new Set(rows.map((r) => r.region).filter(Boolean) as string[])].sort(),
    certifications: certs.map((c) => c.name),
  };
}

export async function getSupplier(ctx: Ctx, id: string) {
  assertCan(ctx, "suppliers.read");
  const s = await db().get<SupplierRow>("SELECT * FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, id]);
  if (!s) throw new NotFoundError("Supplier");
  const o = ctx.orgId;
  return {
    supplier: { ...s, categoryList: json.parse<string[]>(s.categories, []) },
    contacts: (await db().all<{ id: string; name: string; email: string | null; phone: string | null; role: string | null; verified: number }>("SELECT * FROM supplier_contacts WHERE org_id = ? AND supplier_id = ?", [o, id])),
    products: (await db().all<{ id: string; name: string; category: string; list_price: number | null; unit: string; provenance: string }>("SELECT * FROM supplier_products WHERE org_id = ? AND supplier_id = ? ORDER BY name", [o, id])),
    certifications: (await db().all<{ id: string; name: string; expires_on: string | null; provenance: string; source: string | null }>("SELECT * FROM supplier_certifications WHERE org_id = ? AND supplier_id = ?", [o, id])),
    score: (await supplierScore(ctx, id)),
    performance: (await db().all<{ period: string; on_time_rate: number; defect_rate: number; responsiveness_hours: number | null; orders: number }>("SELECT * FROM supplier_performance_records WHERE org_id = ? AND supplier_id = ? ORDER BY period", [o, id])),
    events: (await db().all<{ id: string; kind: string; title: string; detail: string; entity_type: string | null; entity_id: string | null; actor: string; occurred_at: string }>("SELECT * FROM relationship_events WHERE org_id = ? AND supplier_id = ? ORDER BY occurred_at DESC", [o, id])),
    orders: (await db().all<{ id: string; po_number: string; item: string; department: string; quantity: number; unit_price: number; total: number; ordered_on: string; status: string }>("SELECT * FROM purchase_orders WHERE org_id = ? AND supplier_id = ? ORDER BY ordered_on DESC", [o, id])),
    deliveries: (await db().all<{ promised_date: string; delivered_date: string | null; quantity: number; defects: number; po_id: string }>("SELECT * FROM deliveries WHERE org_id = ? AND supplier_id = ? ORDER BY promised_date DESC", [o, id])),
    quotations: (await db().all<{ id: string; event_id: string; unit_price: number | null; payment_terms: string | null; delivery_days: number | null; received_at: string; event_title: string }>(
      "SELECT q.*, e.title AS event_title FROM quotations q JOIN sourcing_events e ON e.id = q.event_id WHERE q.org_id = ? AND q.supplier_id = ? ORDER BY received_at DESC", [o, id])),
    negotiations: (await db().all<{ id: string; reference: string; objective: string; status: string; supplier_price: number | null; updated_at: string }>("SELECT * FROM negotiations WHERE org_id = ? AND supplier_id = ? ORDER BY updated_at DESC", [o, id])),
    contracts: (await db().all<{ id: string; reference: string; title: string; status: string; end_date: string | null; value: number | null }>("SELECT * FROM contracts WHERE org_id = ? AND supplier_id = ? ORDER BY end_date", [o, id])),
  };
}

export const SupplierInput = z.object({
  name: z.string().trim().min(2, "Enter the company name").max(120),
  description: z.string().trim().max(1000).default(""),
  website: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v ? (/^https?:\/\//i.test(v) ? v : `https://${v}`) : null))
    .refine((v) => {
      if (v == null) return true;
      try {
        const u = new URL(v);
        return (u.protocol === "https:" || u.protocol === "http:") && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname);
      } catch {
        return false;
      }
    }, "Enter a website like example.com"),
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

export async function createSupplier(ctx: Ctx, input: unknown, origin: { source: "manual" | "opencorporates"; externalRef?: string | null } = { source: "manual" }): Promise<string> {
  assertCan(ctx, "suppliers.manage");
  const parsed = SupplierInput.safeParse(input);
  if (!parsed.success) throw invalidInput(parsed.error);
  const s = parsed.data;
  if (VETTED.includes(s.status) && !can(ctx, "commitments.approve")) throw new ForbiddenError("New suppliers start as prospects. Someone with approval authority approves them.");
  const dup = await db().get<{ id: string; archived_at: string | null }>("SELECT id, archived_at FROM suppliers WHERE org_id = ? AND lower(name) = lower(?) ORDER BY archived_at NULLS FIRST LIMIT 1", [ctx.orgId, s.name]);
  if (dup && !dup.archived_at) throw new ValidationError(`A supplier named "${s.name}" already exists.`);
  const id = newId("sup");
  const now = new Date().toISOString();
  await db().tx(async () => {
    await db().run(
      `INSERT INTO suppliers (id, org_id, name, description, website, city, country, region, categories, status, risk, min_order_qty, lead_time_days, source, external_ref, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, ctx.orgId, s.name, s.description, s.website, s.city ?? null, s.country ?? null, s.region ?? null, json.str(s.categories), s.status, "unassessed", s.minOrderQty ?? null, s.leadTimeDays ?? null, origin.source, origin.externalRef ?? null, now, now],
    );
    if (s.contactName || s.contactEmail) {
      await db().run("INSERT INTO supplier_contacts (id, org_id, supplier_id, name, email, role, verified) VALUES (?,?,?,?,?,?,0)", [newId("con"), ctx.orgId, id, s.contactName || "Primary contact", s.contactEmail || null, "Primary contact"]);
    }
    await db().run("INSERT INTO relationship_events (id, org_id, supplier_id, kind, title, detail, actor, occurred_at) VALUES (?,?,?,?,?,?,?,?)", [newId("rel"), ctx.orgId, id, "created", "Supplier record created", origin.source === "opencorporates" ? "Created from a company-registry record (OpenCorporates). The registry confirms the legal entity only; capabilities and contacts are unverified." : "Information entered manually; unverified until checked.", ctx.name, now]);
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.created", entityType: "supplier", entityId: id, authorization: "permission:suppliers.manage", result: "success" });
  });
  return id;
}

/** Approved and preferred suppliers pass the "approved suppliers only" policy, so only someone with approval authority can grant it. */
const VETTED = ["approved", "preferred"];

export async function setSupplierStatus(ctx: Ctx, id: string, status: string) {
  assertCan(ctx, "suppliers.manage");
  if (!["prospect", "qualified", "approved", "preferred", "suspended"].includes(status)) throw new ValidationError("Unknown status");
  if (VETTED.includes(status) && !can(ctx, "commitments.approve")) throw new ForbiddenError("Approving a supplier needs approval authority. Ask a procurement manager, finance approver or administrator.");
  const r = await db().run("UPDATE suppliers SET status = ? WHERE org_id = ? AND id = ?", [status, ctx.orgId, id]);
  if (!r.changes) throw new NotFoundError("Supplier");
  await addEvent(ctx.orgId, id, "status", `Status changed to ${status}`, "", ctx.name);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.status_changed", entityType: "supplier", entityId: id, authorization: "permission:suppliers.manage", result: "success", detail: { status } });
}

export async function setSupplierRisk(ctx: Ctx, id: string, risk: string) {
  assertCan(ctx, "suppliers.manage");
  if (!["low", "medium", "high", "unassessed"].includes(risk)) throw new ValidationError("Unknown risk level");
  const r = await db().run("UPDATE suppliers SET risk = ? WHERE org_id = ? AND id = ?", [risk, ctx.orgId, id]);
  if (!r.changes) throw new NotFoundError("Supplier");
  await addEvent(ctx.orgId, id, "risk", `Risk classified ${risk}`, "", ctx.name);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.risk_changed", entityType: "supplier", entityId: id, authorization: "permission:suppliers.manage", result: "success", detail: { risk } });
}

export async function addEvent(orgId: string, supplierId: string, kind: string, title: string, detail: string, actor: string, entity?: { type: string; id: string }) {
  await db().run(
    "INSERT INTO relationship_events (id, org_id, supplier_id, kind, title, detail, entity_type, entity_id, actor, occurred_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [newId("rel"), orgId, supplierId, kind, title, detail, entity?.type ?? null, entity?.id ?? null, actor, new Date().toISOString()],
  );
}

export async function addSupplierNote(ctx: Ctx, supplierId: string, note: string) {
  assertCan(ctx, "suppliers.manage");
  const text = note.trim();
  if (text.length < 2) throw new ValidationError("Write a note first.");
  if (!(await db().get("SELECT 1 FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, supplierId]))) throw new NotFoundError("Supplier");
  await addEvent(ctx.orgId, supplierId, "note", "Note", text.slice(0, 2000), ctx.name);
}

/**
 * Payment-detail changes are a classic fraud vector. Any change places the supplier
 * on payment hold until a different user with the payment-details permission
 * verifies it out-of-band.
 */
export async function updatePaymentDetails(ctx: Ctx, supplierId: string, details: { bankName: string; accountNumber: string; routing: string }) {
  assertCan(ctx, "suppliers.manage");
  if (!details.bankName.trim() || details.accountNumber.replace(/\s/g, "").length < 4 || details.routing.replace(/\s/g, "").length < 4) {
    throw new ValidationError("Enter the bank name, account number and routing number.");
  }
  const s = await db().get<{ payment_details_fingerprint: string | null; name: string }>("SELECT payment_details_fingerprint, name FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, supplierId]);
  if (!s) throw new NotFoundError("Supplier");
  const fp = paymentFingerprint(details);
  if (fp === s.payment_details_fingerprint) return { changed: false, unchanged: true };
  const changed = s.payment_details_fingerprint != null;
  const now = new Date().toISOString();
  // Only a fingerprint is stored; full bank details belong in the ERP / payment system.
  await db().run("UPDATE suppliers SET payment_details_fingerprint = ?, payment_details_changed_at = ?, payment_hold = ? WHERE org_id = ? AND id = ?", [fp, now, changed ? 1 : 0, ctx.orgId, supplierId]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: changed ? "supplier.payment_details_changed" : "supplier.payment_details_recorded", entityType: "supplier", entityId: supplierId, authorization: "permission:suppliers.manage", result: changed ? "hold_applied" : "success", detail: { last4: details.accountNumber.slice(-4) } });
  if (changed) {
    await addEvent(ctx.orgId, supplierId, "risk", "Payment details changed — payment hold applied", `Changed by ${ctx.name}. Verify by phone using a number already on file.`, "Compliance & Policy Agent");
    await notifyPermission(ctx.orgId, "suppliers.payment_details", { severity: "critical", title: `${s.name}: payment details changed`, body: "Payments and commitments are on hold until a second person verifies the change.", link: `/app/suppliers/${supplierId}` }, { exclude: ctx.userId });
  }
  return { changed, unchanged: false };
}

export async function verifyPaymentDetails(ctx: Ctx, supplierId: string) {
  assertCan(ctx, "suppliers.payment_details");
  const last = await db().get<{ actor_id: string }>("SELECT actor_id FROM audit_events WHERE org_id = ? AND entity_id = ? AND action = 'supplier.payment_details_changed' ORDER BY created_at DESC LIMIT 1", [ctx.orgId, supplierId]);
  if (last?.actor_id === ctx.userId) throw new ValidationError("A different person must verify payment details than the one who changed them.");
  const r = await db().run("UPDATE suppliers SET payment_hold = 0 WHERE org_id = ? AND id = ?", [ctx.orgId, supplierId]);
  if (!r.changes) throw new NotFoundError("Supplier");
  await addEvent(ctx.orgId, supplierId, "verification", "Payment details verified", `Verified by ${ctx.name}.`, ctx.name);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.payment_details_verified", entityType: "supplier", entityId: supplierId, authorization: "permission:suppliers.payment_details", result: "success" });
}

export async function verifyCertification(ctx: Ctx, certId: string) {
  assertCan(ctx, "suppliers.manage");
  if (!can(ctx, "commitments.approve")) throw new ForbiddenError("Verifying a certificate needs approval authority. Ask a procurement manager, finance approver or administrator.");
  const c = await db().get<{ supplier_id: string; name: string }>("SELECT supplier_id, name FROM supplier_certifications WHERE org_id = ? AND id = ?", [ctx.orgId, certId]);
  if (!c) throw new NotFoundError("Certification");
  await db().run("UPDATE supplier_certifications SET provenance = 'verified', source = ? WHERE org_id = ? AND id = ?", [`Certificate checked by ${ctx.name}`, ctx.orgId, certId]);
  await addEvent(ctx.orgId, c.supplier_id, "verification", `${c.name} certificate verified`, "", ctx.name);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.certification_verified", entityType: "supplier", entityId: c.supplier_id, authorization: "permission:suppliers.manage", result: "success", detail: { cert: c.name } });
}

// ---------------------------------------------------------------- Editing, archiving, contacts

export const SupplierUpdateInput = SupplierInput.omit({ status: true, contactName: true, contactEmail: true });

export async function updateSupplier(ctx: Ctx, id: string, input: unknown) {
  assertCan(ctx, "suppliers.manage");
  const parsed = SupplierUpdateInput.safeParse(input);
  if (!parsed.success) throw invalidInput(parsed.error);
  const v = parsed.data;
  const before = await db().get<SupplierRow>("SELECT * FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, id]);
  if (!before) throw new NotFoundError("Supplier");
  const clash = await db().get("SELECT 1 FROM suppliers WHERE org_id = ? AND lower(name) = lower(?) AND id <> ? AND archived_at IS NULL", [ctx.orgId, v.name, id]);
  if (clash) throw new ValidationError(`Another supplier is already named "${v.name}".`);
  await db().run(
    "UPDATE suppliers SET name = ?, description = ?, website = ?, city = ?, country = ?, region = ?, categories = ?, min_order_qty = ?, lead_time_days = ?, updated_at = ? WHERE org_id = ? AND id = ?",
    [v.name, v.description, v.website, v.city ?? null, v.country ?? null, v.region ?? null, json.str(v.categories), v.minOrderQty ?? null, v.leadTimeDays ?? null, new Date().toISOString(), ctx.orgId, id],
  );
  const changed = (["name", "description", "website", "city", "country", "region", "min_order_qty", "lead_time_days"] as const).filter((k) => {
    const map: Record<string, unknown> = { name: v.name, description: v.description, website: v.website, city: v.city ?? null, country: v.country ?? null, region: v.region ?? null, min_order_qty: v.minOrderQty ?? null, lead_time_days: v.leadTimeDays ?? null };
    return (before[k] ?? null) !== map[k];
  });
  if (before.categories !== json.str(v.categories)) (changed as string[]).push("categories");
  await addEvent(ctx.orgId, id, "edit", "Supplier details updated", changed.length ? `Changed: ${changed.join(", ").replace(/_/g, " ")}.` : "No changes.", ctx.name);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.updated", entityType: "supplier", entityId: id, authorization: "permission:suppliers.manage", result: "success", detail: { changed } });
}

export async function setSupplierArchived(ctx: Ctx, id: string, archived: boolean) {
  assertCan(ctx, "suppliers.manage");
  const s = await db().get<{ name: string; archived_at: string | null }>("SELECT name, archived_at FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, id]);
  if (!s) throw new NotFoundError("Supplier");
  if (archived === Boolean(s.archived_at)) return;
  if (archived) {
    const open = (await db().get<{ c: number }>("SELECT COUNT(*) c FROM negotiations WHERE org_id = ? AND supplier_id = ? AND status NOT IN ('approved','closed','cancelled')", [ctx.orgId, id]))!.c;
    if (open) throw new ValidationError(`${s.name} has ${open} open negotiation(s). Close or cancel them before archiving.`);
  } else {
    const clash = await db().get("SELECT 1 FROM suppliers WHERE org_id = ? AND lower(name) = lower(?) AND id <> ? AND archived_at IS NULL", [ctx.orgId, s.name, id]);
    if (clash) throw new ValidationError(`Another active supplier is named "${s.name}". Rename one of them first.`);
  }
  await db().run("UPDATE suppliers SET archived_at = ?, updated_at = ? WHERE org_id = ? AND id = ?", [archived ? new Date().toISOString() : null, new Date().toISOString(), ctx.orgId, id]);
  await addEvent(ctx.orgId, id, "status", archived ? "Supplier archived" : "Supplier restored", "", ctx.name);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: archived ? "supplier.archived" : "supplier.restored", entityType: "supplier", entityId: id, authorization: "permission:suppliers.manage", result: "success" });
}

export const ContactInput = z.object({
  name: z.string().trim().min(2, "Enter the contact's name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(200).optional().or(z.literal("")).transform((v) => v || null),
  phone: z.string().trim().max(40).optional().transform((v) => v || null),
  role: z.string().trim().max(80).optional().transform((v) => v || null),
});

export async function addContact(ctx: Ctx, supplierId: string, input: unknown): Promise<string> {
  assertCan(ctx, "suppliers.manage");
  const parsed = ContactInput.safeParse(input);
  if (!parsed.success) throw invalidInput(parsed.error);
  const v = parsed.data;
  if (!(await db().get("SELECT 1 FROM suppliers WHERE org_id = ? AND id = ?", [ctx.orgId, supplierId]))) throw new NotFoundError("Supplier");
  if (v.email && (await db().get("SELECT 1 FROM supplier_contacts WHERE org_id = ? AND supplier_id = ? AND lower(email) = ?", [ctx.orgId, supplierId, v.email]))) throw new ValidationError(`${v.email} is already a contact for this supplier.`);
  const id = newId("con");
  await db().run("INSERT INTO supplier_contacts (id, org_id, supplier_id, name, email, phone, role, verified, created_at) VALUES (?,?,?,?,?,?,?,0,?)", [id, ctx.orgId, supplierId, v.name, v.email, v.phone, v.role, new Date().toISOString()]);
  await addEvent(ctx.orgId, supplierId, "contact", `Contact added: ${v.name}`, v.email ? `${v.email} (unverified)` : "", ctx.name);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.contact_added", entityType: "supplier", entityId: supplierId, authorization: "permission:suppliers.manage", result: "success", detail: { contactId: id } });
  return id;
}

async function loadContact(ctx: Ctx, contactId: string) {
  const c = await db().get<{ id: string; supplier_id: string; name: string; email: string | null; verified: number }>("SELECT id, supplier_id, name, email, verified FROM supplier_contacts WHERE org_id = ? AND id = ?", [ctx.orgId, contactId]);
  if (!c) throw new NotFoundError("Contact");
  return c;
}

export async function updateContact(ctx: Ctx, contactId: string, input: unknown) {
  assertCan(ctx, "suppliers.manage");
  const parsed = ContactInput.safeParse(input);
  if (!parsed.success) throw invalidInput(parsed.error);
  const v = parsed.data;
  const c = await loadContact(ctx, contactId);
  // A changed email address is unverified again: replies from it are no longer trusted.
  const emailChanged = (c.email ?? null) !== v.email;
  await db().run("UPDATE supplier_contacts SET name = ?, email = ?, phone = ?, role = ?, verified = CASE WHEN ? THEN 0 ELSE verified END WHERE org_id = ? AND id = ?", [v.name, v.email, v.phone, v.role, emailChanged, ctx.orgId, contactId]);
  await addEvent(ctx.orgId, c.supplier_id, "contact", `Contact updated: ${v.name}`, emailChanged ? "Email address changed; marked unverified." : "", ctx.name);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.contact_updated", entityType: "supplier", entityId: c.supplier_id, authorization: "permission:suppliers.manage", result: "success", detail: { contactId, emailChanged } });
}

export async function removeContact(ctx: Ctx, contactId: string) {
  assertCan(ctx, "suppliers.manage");
  const c = await loadContact(ctx, contactId);
  await db().run("DELETE FROM supplier_contacts WHERE org_id = ? AND id = ?", [ctx.orgId, contactId]);
  await addEvent(ctx.orgId, c.supplier_id, "contact", `Contact removed: ${c.name}`, "", ctx.name);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "supplier.contact_removed", entityType: "supplier", entityId: c.supplier_id, authorization: "permission:suppliers.manage", result: "success", detail: { contactId } });
}

/** A person confirms a contact out of band (for example by phone). Only then are replies from it treated as verified. */
export async function setContactVerified(ctx: Ctx, contactId: string, verified: boolean) {
  assertCan(ctx, "suppliers.manage");
  const c = await loadContact(ctx, contactId);
  if (verified && !c.email) throw new ValidationError("Add an email address before verifying this contact.");
  await db().run("UPDATE supplier_contacts SET verified = ? WHERE org_id = ? AND id = ?", [verified ? 1 : 0, ctx.orgId, contactId]);
  await addEvent(ctx.orgId, c.supplier_id, "verification", verified ? `Contact verified: ${c.name}` : `Contact marked unverified: ${c.name}`, verified ? `Confirmed by ${ctx.name}.` : "", ctx.name);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: verified ? "supplier.contact_verified" : "supplier.contact_unverified", entityType: "supplier", entityId: c.supplier_id, authorization: "permission:suppliers.manage", result: "success", detail: { contactId } });
}

export async function listContacts(ctx: Ctx, supplierId: string) {
  assertCan(ctx, "suppliers.read");
  return db().all<{ id: string; name: string; email: string | null; phone: string | null; role: string | null; verified: number }>(
    "SELECT id, name, email, phone, role, verified FROM supplier_contacts WHERE org_id = ? AND supplier_id = ? ORDER BY verified DESC, name",
    [ctx.orgId, supplierId],
  );
}
