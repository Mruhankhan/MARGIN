/**
 * Opportunities, supplier performance, market intelligence, reporting,
 * command-center metrics and search — all computed from the organization's own records.
 */
import { db, json } from "@/server/db/client";
import { daysBetween } from "@/shared/dates";
import { round2 } from "@/shared/money";
import { detectOpportunities, type DetectedOpportunity } from "@/server/domain/opportunities";
import { assertCan, type Ctx, NotFoundError, ValidationError } from "./context";
import { recordAudit } from "./audit";
import { dateOffset, likeTerm } from "@/server/db/sql";

export interface OpportunityRow {
  id: string;
  kind: string;
  title: string;
  description: string;
  supplier_id: string | null;
  supplier_name: string | null;
  evidence: string;
  baseline: string;
  alternative: string;
  estimated_annual_savings: number;
  methodology: string;
  confidence: string;
  risks: string;
  recommended_action: string;
  approval_required: string;
  status: string;
  realized_savings: number | null;
  realized_verified_by_name: string | null;
  detected_at: string;
}

export async function listOpportunities(ctx: Ctx, f: { status?: string; kind?: string } = {}): Promise<OpportunityRow[]> {
  return (await db()
    .all<OpportunityRow>(
      `SELECT o.*, s.name AS supplier_name, u.name AS realized_verified_by_name FROM opportunities o
       LEFT JOIN suppliers s ON s.id = o.supplier_id LEFT JOIN users u ON u.id = o.realized_verified_by
       WHERE o.org_id = ? ORDER BY CASE o.status WHEN 'dismissed' THEN 1 ELSE 0 END, o.estimated_annual_savings DESC`,
      [ctx.orgId],
    ))
    .filter((o) => (!f.status || o.status === f.status) && (!f.kind || o.kind === f.kind));
}

export async function getOpportunity(ctx: Ctx, id: string) {
  const o = (await listOpportunities(ctx)).find((x) => x.id === id);
  if (!o) throw new NotFoundError("Opportunity");
  return { ...o, evidenceList: json.parse<DetectedOpportunity["evidence"]>(o.evidence, []) };
}

async function loadDetectionInputs(orgId: string) {
  const supplierName = new Map((await db().all<{ id: string; name: string }>("SELECT id, name FROM suppliers WHERE org_id = ?", [orgId])).map((s) => [s.id, s.name]));
  const orders = await db().all<{ id: string; po_number: string; supplier_id: string; item: string; category: string; department: string; quantity: number; unit_price: number; shipping: number; ordered_on: string }>(
    "SELECT * FROM purchase_orders WHERE org_id = ? AND status <> 'cancelled'",
    [orgId],
  );
  const quotes = await db().all<{ supplier_id: string; unit_price: number; received_at: string; item: string; risk: string }>(
    `SELECT q.supplier_id, q.unit_price, q.received_at, ri.name AS item, s.risk FROM quotations q
     JOIN sourcing_events e ON e.id = q.event_id JOIN purchase_request_items ri ON ri.request_id = e.request_id JOIN suppliers s ON s.id = q.supplier_id
     WHERE q.org_id = ? AND q.unit_price IS NOT NULL`,
    [orgId],
  );
  // Quote items are matched to PO items by the catalogue name where possible.
  const products = await db().all<{ supplier_id: string; name: string }>("SELECT supplier_id, name FROM supplier_products WHERE org_id = ?", [orgId]);
  const contracts = await db().all<{ id: string; title: string; supplier_id: string | null; end_date: string | null; auto_renewal: number | null; renewal_notice_days: number | null; value: number | null; status: string }>(
    "SELECT * FROM contracts WHERE org_id = ? AND status IN ('active','expiring')",
    [orgId],
  );
  const perf = await db().all<{ supplier_id: string; period: string; on_time_rate: number; defect_rate: number }>("SELECT * FROM supplier_performance_records WHERE org_id = ?", [orgId]);
  const poItems = new Set(orders.map((o) => o.item));
  return {
    orders: orders.map((o) => ({ id: o.id, poNumber: o.po_number, supplierId: o.supplier_id, supplierName: supplierName.get(o.supplier_id) ?? "", item: o.item, category: o.category, department: o.department, quantity: o.quantity, unitPrice: o.unit_price, shipping: o.shipping, orderedOn: o.ordered_on })),
    quotes: quotes
      .filter((q) => q.risk !== "high")
      .map((q) => {
        const catalogue = products.find((p) => p.supplier_id === q.supplier_id && poItems.has(p.name) && q.item.toLowerCase().includes(p.name.toLowerCase().split(" ").slice(0, 3).join(" ")));
        return { supplierId: q.supplier_id, supplierName: supplierName.get(q.supplier_id) ?? "", item: catalogue?.name ?? q.item, unitPrice: q.unit_price, receivedAt: q.received_at };
      }),
    contracts: contracts.map((c) => ({ id: c.id, title: c.title, supplierId: c.supplier_id, supplierName: c.supplier_id ? supplierName.get(c.supplier_id) ?? null : null, endDate: c.end_date, autoRenewal: c.auto_renewal == null ? null : Boolean(c.auto_renewal), renewalNoticeDays: c.renewal_notice_days, value: c.value })),
    performance: perf.map((p) => ({ supplierId: p.supplier_id, supplierName: supplierName.get(p.supplier_id) ?? "", period: p.period, onTimeRate: p.on_time_rate, defectRate: p.defect_rate })),
  };
}

/** Recompute opportunities from current data. Existing statuses and realized savings are preserved. */
export async function runOpportunityDetection(ctx: Ctx, actor: "user" | "agent" = "user") {
  assertCan(ctx, "suppliers.read");
  const detected = detectOpportunities({ ...(await loadDetectionInputs(ctx.orgId)), now: new Date() });
  let created = 0;
  let updated = 0;
  await db().tx(async () => {
    for (const o of detected) {
      const existing = await db().get<{ id: string }>("SELECT id FROM opportunities WHERE org_id = ? AND detection_key = ?", [ctx.orgId, o.detectionKey]);
      const values = [o.kind, o.title, o.description, o.supplierId, json.str(o.evidence), o.baseline, o.alternative, o.estimatedAnnualSavings, o.methodology, o.confidence, o.risks, o.recommendedAction, o.approvalRequired];
      if (existing) {
        await db().run(
          `UPDATE opportunities SET kind=?, title=?, description=?, supplier_id=?, evidence=?, baseline=?, alternative=?, estimated_annual_savings=?, methodology=?, confidence=?, risks=?, recommended_action=?, approval_required=? WHERE org_id = ? AND id = ?`,
          [...values, ctx.orgId, existing.id],
        );
        updated++;
      } else {
        await db().run(
          `INSERT INTO opportunities (id, org_id, detection_key, kind, title, description, supplier_id, evidence, baseline, alternative, estimated_annual_savings, methodology, confidence, risks, recommended_action, approval_required, detected_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [`opp_${Math.random().toString(36).slice(2, 10)}`, ctx.orgId, o.detectionKey, ...values, new Date().toISOString()],
        );
        created++;
      }
    }
  });
  await recordAudit({ orgId: ctx.orgId, actor: actor === "agent" ? { type: "agent", agent: "Opportunity Detection Agent" } : { type: "user", ctx }, action: "opportunities.detected", authorization: "level 1 research", result: "success", detail: { created, updated } });
  return { created, updated, total: detected.length };
}

export async function setOpportunityStatus(ctx: Ctx, id: string, status: string) {
  assertCan(ctx, "negotiations.manage");
  if (!["new", "reviewing", "accepted", "dismissed"].includes(status)) throw new ValidationError("Unknown status");
  const r = await db().run("UPDATE opportunities SET status = ? WHERE org_id = ? AND id = ?", [status, ctx.orgId, id]);
  if (!r.changes) throw new NotFoundError("Opportunity");
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "opportunity.status_changed", entityType: "opportunity", entityId: id, authorization: "permission:negotiations.manage", result: status });
}

/** Realized savings must be entered and verified by a person with commitment authority. */
export async function recordRealizedSavings(ctx: Ctx, id: string, amount: number) {
  assertCan(ctx, "commitments.approve");
  if (!(amount >= 0)) throw new ValidationError("Enter the verified savings amount.");
  const r = await db().run("UPDATE opportunities SET realized_savings = ?, realized_verified_by = ?, status = 'realized' WHERE org_id = ? AND id = ?", [round2(amount), ctx.userId, ctx.orgId, id]);
  if (!r.changes) throw new NotFoundError("Opportunity");
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "opportunity.savings_verified", entityType: "opportunity", entityId: id, authorization: "permission:commitments.approve", result: "success", detail: { amount } });
}

// ---------------------------------------------------------------- Performance

export async function performanceOverview(ctx: Ctx) {
  const rows = await db().all<{ supplier_id: string; name: string; period: string; on_time_rate: number; defect_rate: number; responsiveness_hours: number | null }>(
    "SELECT p.*, s.name FROM supplier_performance_records p JOIN suppliers s ON s.id = p.supplier_id WHERE p.org_id = ? ORDER BY s.name, p.period",
    [ctx.orgId],
  );
  const bySupplier = new Map<string, typeof rows>();
  for (const r of rows) bySupplier.set(r.supplier_id, [...(bySupplier.get(r.supplier_id) ?? []), r]);
  const deliveries = await db().all<{ supplier_id: string; late: number; total: number; avg_late: number | null }>(
    `SELECT supplier_id, SUM(CASE WHEN delivered_date > promised_date THEN 1 ELSE 0 END) late, COUNT(*) total,
       AVG(CASE WHEN delivered_date > promised_date THEN delivered_date - promised_date END) avg_late
     FROM deliveries WHERE org_id = ? AND promised_date >= ?::date GROUP BY supplier_id`,
    [ctx.orgId, dateOffset(-180)],
  );
  return [...bySupplier.entries()].map(([sid, rs]) => {
    const last3 = rs.slice(-3);
    const prev3 = rs.slice(-6, -3);
    const avg = (xs: typeof rs, k: "on_time_rate" | "defect_rate") => (xs.length ? xs.reduce((a, x) => a + x[k], 0) / xs.length : null);
    const recentOnTime = avg(last3, "on_time_rate");
    const priorOnTime = avg(prev3, "on_time_rate");
    const d = deliveries.find((x) => x.supplier_id === sid);
    return {
      supplierId: sid,
      name: rs[0].name,
      series: rs.map((r) => ({ period: r.period, onTime: r.on_time_rate, defects: r.defect_rate })),
      onTime: recentOnTime,
      onTimeChange: recentOnTime != null && priorOnTime != null ? round2(recentOnTime - priorOnTime) : null,
      defectRate: avg(last3, "defect_rate"),
      // Average only the periods that recorded a response time; a missing one is unknown, not zero hours.
      responsiveness: ((xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null))(last3.map((x) => x.responsiveness_hours).filter((h): h is number => h != null)),
      lateDeliveries: d?.late ?? 0,
      deliveries: d?.total ?? 0,
      avgDaysLate: d?.avg_late ?? null,
    };
  }).sort((a, b) => (a.onTime ?? 1) - (b.onTime ?? 1));
}

// ---------------------------------------------------------------- Market intelligence (internal data only)

export async function marketIntelligence(ctx: Ctx) {
  const items = await db().all<{ item: string; category: string; first_price: number; last_price: number; first_date: string; last_date: string; orders: number; spend: number }>(
    `SELECT item, category,
       (SELECT unit_price FROM purchase_orders p2 WHERE p2.org_id = ? AND p2.status <> 'cancelled' AND p2.item = p.item ORDER BY ordered_on ASC LIMIT 1) AS first_price,
       (SELECT unit_price FROM purchase_orders p2 WHERE p2.org_id = ? AND p2.status <> 'cancelled' AND p2.item = p.item ORDER BY ordered_on DESC LIMIT 1) AS last_price,
       MIN(ordered_on) AS first_date, MAX(ordered_on) AS last_date, COUNT(*) AS orders, SUM(total) AS spend
     FROM purchase_orders p WHERE org_id = ? AND status <> 'cancelled' AND ordered_on >= ?::date GROUP BY item, category ORDER BY spend DESC`,
    [ctx.orgId, ctx.orgId, ctx.orgId, dateOffset(-365)],
  );
  const quotes = await db().all<{ item: string; supplier: string; unit_price: number; received_at: string }>(
    `SELECT ri.name AS item, s.name AS supplier, q.unit_price, q.received_at FROM quotations q JOIN sourcing_events e ON e.id = q.event_id
     JOIN purchase_request_items ri ON ri.request_id = e.request_id JOIN suppliers s ON s.id = q.supplier_id WHERE q.org_id = ? AND q.unit_price IS NOT NULL ORDER BY q.unit_price`,
    [ctx.orgId],
  );
  const series = await db().all<{ item: string; month: string; price: number }>(
    `SELECT item, to_char(ordered_on, 'YYYY-MM') AS month, SUM(unit_price * quantity) / SUM(quantity) price FROM purchase_orders WHERE org_id = ? AND status <> 'cancelled' AND ordered_on >= ?::date GROUP BY item, month ORDER BY month`,
    [ctx.orgId, dateOffset(-365)],
  );
  return {
    items: items.map((i) => ({ ...i, change: i.first_price ? (i.last_price - i.first_price) / i.first_price : 0, series: series.filter((s) => s.item === i.item) })),
    quotes,
    externalFeedConfigured: false,
  };
}

// ---------------------------------------------------------------- Reports

export async function spendReport(ctx: Ctx) {
  const o = ctx.orgId;
  const byCategory = await db().all<{ label: string; spend: number; orders: number }>("SELECT category label, SUM(total) spend, COUNT(*) orders FROM purchase_orders WHERE org_id = ? AND status <> 'cancelled' AND ordered_on >= ?::date GROUP BY category ORDER BY spend DESC", [o, dateOffset(-365)]);
  const bySupplier = await db().all<{ label: string; spend: number; orders: number; id: string }>("SELECT s.name label, s.id, SUM(p.total) spend, COUNT(*) orders FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id WHERE p.org_id = ? AND p.status <> 'cancelled' AND p.ordered_on >= ?::date GROUP BY s.id ORDER BY spend DESC", [o, dateOffset(-365)]);
  const byDepartment = await db().all<{ label: string; spend: number; orders: number }>("SELECT department label, SUM(total) spend, COUNT(*) orders FROM purchase_orders WHERE org_id = ? AND status <> 'cancelled' AND ordered_on >= ?::date GROUP BY department ORDER BY spend DESC", [o, dateOffset(-365)]);
  const byMonth = await db().all<{ label: string; spend: number }>("SELECT to_char(ordered_on, 'YYYY-MM') label, SUM(total) spend FROM purchase_orders WHERE org_id = ? AND status <> 'cancelled' AND ordered_on >= ?::date GROUP BY label ORDER BY label", [o, dateOffset(-365)]);
  const savings = (await db().get<{ estimated: number; realized: number; realized_count: number }>("SELECT COALESCE(SUM(CASE WHEN status != 'dismissed' THEN estimated_annual_savings END),0) estimated, COALESCE(SUM(realized_savings),0) realized, COUNT(realized_savings) realized_count FROM opportunities WHERE org_id = ?", [o]))!;
  const negotiated = await db().all<{ reference: string; supplier: string; baseline_price: number | null; supplier_price: number | null; quantity: number; quantity_period: string; status: string }>(
    "SELECT n.reference, s.name supplier, n.baseline_price, n.supplier_price, n.quantity, n.quantity_period, n.status FROM negotiations n JOIN suppliers s ON s.id = n.supplier_id WHERE n.org_id = ?",
    [o],
  );
  const total = byCategory.reduce((a, r) => a + r.spend, 0);
  return { total, byCategory, bySupplier, byDepartment, byMonth, savings, negotiated };
}

// ---------------------------------------------------------------- Command center

export async function commandCenter(ctx: Ctx) {
  const o = ctx.orgId;
  const spend = (await db().get<{ s: number }>("SELECT COALESCE(SUM(total),0) s FROM purchase_orders WHERE org_id = ? AND status <> 'cancelled' AND ordered_on >= ?::date", [o, dateOffset(-365)]))!.s;
  const est = (await db().get<{ s: number }>("SELECT COALESCE(SUM(estimated_annual_savings),0) s FROM opportunities WHERE org_id = ? AND status NOT IN ('dismissed','realized')", [o]))!.s;
  const realized = (await db().get<{ s: number }>("SELECT COALESCE(SUM(realized_savings),0) s FROM opportunities WHERE org_id = ?", [o]))!.s;
  const activeSuppliers = (await db().get<{ c: number }>("SELECT COUNT(*) c FROM suppliers WHERE org_id = ? AND status IN ('approved','preferred','qualified')", [o]))!.c;
  const activeNeg = (await db().get<{ c: number }>("SELECT COUNT(*) c FROM negotiations WHERE org_id = ? AND status NOT IN ('approved','closed','cancelled')", [o]))!.c;
  const pending = (await db().get<{ c: number }>("SELECT COUNT(*) c FROM approvals WHERE org_id = ? AND status = 'pending'", [o]))!.c;
  const riskAlerts = (await db().get<{ c: number }>("SELECT COUNT(*) c FROM suppliers WHERE org_id = ? AND (risk = 'high' OR payment_hold = 1)", [o]))!.c
    + (await db().get<{ c: number }>("SELECT COUNT(*) c FROM opportunities WHERE org_id = ? AND kind = 'performance' AND status NOT IN ('dismissed','realized')", [o]))!.c;
  const monthly = await db().all<{ month: string; spend: number }>("SELECT to_char(ordered_on, 'YYYY-MM') AS month, SUM(total) spend FROM purchase_orders WHERE org_id = ? AND status <> 'cancelled' AND ordered_on >= ?::date GROUP BY month ORDER BY month", [o, dateOffset(-365)]);
  const recentActivity = await db().all<{ id: string; actor_type: string; actor_label: string; action: string; entity_type: string | null; entity_id: string | null; result: string; created_at: string }>(
    "SELECT id, actor_type, actor_label, action, entity_type, entity_id, result, created_at FROM audit_events WHERE org_id = ? ORDER BY created_at DESC LIMIT 8",
    [o],
  );
  const supplierEvents = await db().all<{ id: string; supplier_id: string; supplier_name: string; kind: string; title: string; occurred_at: string }>(
    "SELECT r.id, r.supplier_id, s.name supplier_name, r.kind, r.title, r.occurred_at FROM relationship_events r JOIN suppliers s ON s.id = r.supplier_id WHERE r.org_id = ? ORDER BY r.occurred_at DESC LIMIT 6",
    [o],
  );
  const renewals = await db().all<{ id: string; reference: string; title: string; end_date: string; auto_renewal: number | null; value: number | null; supplier_name: string | null }>(
    "SELECT c.id, c.reference, c.title, c.end_date, c.auto_renewal, c.value, s.name supplier_name FROM contracts c LEFT JOIN suppliers s ON s.id = c.supplier_id WHERE c.org_id = ? AND c.status = 'active' AND c.end_date <= ?::date ORDER BY c.end_date",
    [o, dateOffset(120)],
  );
  return {
    metrics: { spend, est, realized, activeSuppliers, activeNeg, pending, riskAlerts },
    monthly,
    recentActivity,
    supplierEvents,
    renewals: renewals.map((r) => ({ ...r, daysLeft: daysBetween(new Date(), r.end_date) })),
  };
}

// ---------------------------------------------------------------- Search

export async function search(ctx: Ctx, q: string) {
  const term = likeTerm(q);
  if (q.trim().length < 2) return { suppliers: [], requests: [], negotiations: [], contracts: [], events: [], orders: [] };
  const o = ctx.orgId;
  return {
    suppliers: (await db().all<{ id: string; name: string; status: string; city: string | null }>("SELECT id, name, status, city FROM suppliers WHERE org_id = ? AND (lower(name) LIKE ? ESCAPE '\\' OR lower(description) LIKE ? ESCAPE '\\' OR lower(categories) LIKE ? ESCAPE '\\') LIMIT 10", [o, term, term, term])),
    requests: (await db().all<{ id: string; reference: string; title: string; status: string }>("SELECT id, reference, title, status FROM purchase_requests WHERE org_id = ? AND (lower(title) LIKE ? ESCAPE '\\' OR lower(reference) LIKE ? ESCAPE '\\' OR lower(category) LIKE ? ESCAPE '\\') LIMIT 10", [o, term, term, term])),
    negotiations: (await db().all<{ id: string; reference: string; objective: string; status: string; supplier_name: string }>("SELECT n.id, n.reference, n.objective, n.status, s.name supplier_name FROM negotiations n JOIN suppliers s ON s.id = n.supplier_id WHERE n.org_id = ? AND (lower(n.objective) LIKE ? ESCAPE '\\' OR lower(n.reference) LIKE ? ESCAPE '\\' OR lower(s.name) LIKE ? ESCAPE '\\') LIMIT 10", [o, term, term, term])),
    contracts: (await db().all<{ id: string; reference: string; title: string; status: string }>("SELECT id, reference, title, status FROM contracts WHERE org_id = ? AND (lower(title) LIKE ? ESCAPE '\\' OR lower(reference) LIKE ? ESCAPE '\\' OR lower(body) LIKE ? ESCAPE '\\') LIMIT 10", [o, term, term, term])),
    events: (await db().all<{ id: string; reference: string; title: string; status: string }>("SELECT id, reference, title, status FROM sourcing_events WHERE org_id = ? AND (lower(title) LIKE ? ESCAPE '\\' OR lower(reference) LIKE ? ESCAPE '\\') LIMIT 10", [o, term, term])),
    orders: (await db().all<{ id: string; po_number: string; item: string; status: string; supplier_name: string }>("SELECT p.id, p.po_number, p.item, p.status, s.name supplier_name FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id WHERE p.org_id = ? AND (lower(p.po_number) LIKE ? ESCAPE '\\' OR lower(p.item) LIKE ? ESCAPE '\\' OR lower(s.name) LIKE ? ESCAPE '\\') LIMIT 10", [o, term, term, term])),
  };
}

// ---------------------------------------------------------------- Agent activity

export async function listAgentRuns(ctx: Ctx, limit = 50) {
  const runs = await db().all<{ id: string; command: string; intent: string; status: string; summary: string; provider: string; result_link: string | null; started_by_name: string | null; created_at: string }>(
    "SELECT r.*, u.name started_by_name FROM agent_runs r LEFT JOIN users u ON u.id = r.started_by WHERE r.org_id = ? ORDER BY r.created_at DESC LIMIT ?",
    [ctx.orgId, limit],
  );
  const tasks = await db().all<{ run_id: string; position: number; agent: string; title: string; status: string; output: string }>(
    `SELECT run_id, position, agent, title, status, output FROM agent_tasks WHERE org_id = ? AND run_id IN (${runs.map(() => "?").join(",") || "''"}) ORDER BY position`,
    [ctx.orgId, ...runs.map((r) => r.id)],
  );
  return runs.map((r) => ({ ...r, tasks: tasks.filter((t) => t.run_id === r.id) }));
}
