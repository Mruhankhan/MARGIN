/**
 * Procurement opportunity engine — every opportunity is computed from internal
 * records (purchase orders, quotations, contracts, performance) with its
 * evidence and methodology attached. No external market prices are invented;
 * estimated savings are always labelled as estimates.
 */
import { round2 } from "@/shared/money";
import { daysBetween } from "@/shared/dates";

export interface PoRow {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  item: string;
  category: string;
  department: string;
  quantity: number;
  unitPrice: number;
  shipping: number;
  orderedOn: string;
}

export interface QuoteRow {
  supplierId: string;
  supplierName: string;
  item: string;
  unitPrice: number;
  receivedAt: string;
}

export interface ContractRow {
  id: string;
  title: string;
  supplierId: string | null;
  supplierName: string | null;
  endDate: string | null;
  autoRenewal: boolean | null;
  renewalNoticeDays: number | null;
  value: number | null;
}

export interface PerformanceRow {
  supplierId: string;
  supplierName: string;
  period: string;
  onTimeRate: number;
  defectRate: number;
}

export interface DetectedOpportunity {
  detectionKey: string;
  kind: "price_variance" | "price_increase" | "consolidation" | "alternative_supplier" | "renewal" | "performance" | "shipping";
  title: string;
  description: string;
  supplierId: string | null;
  evidence: { label: string; value: string; ref?: string }[];
  baseline: string;
  alternative: string;
  estimatedAnnualSavings: number;
  methodology: string;
  confidence: "low" | "medium" | "high";
  risks: string;
  recommendedAction: string;
  approvalRequired: string;
}

const money = (n: number) => `$${n.toFixed(2)}`;
const usd0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

function annualizedQuantity(rows: PoRow[], now: Date): number {
  const total = rows.reduce((a, r) => a + r.quantity, 0);
  const first = rows.reduce((m, r) => (r.orderedOn < m ? r.orderedOn : m), rows[0].orderedOn);
  const span = Math.max(90, daysBetween(first, now));
  return (total / span) * 365;
}

export function detectOpportunities(input: { orders: PoRow[]; quotes: QuoteRow[]; contracts: ContractRow[]; performance: PerformanceRow[]; now?: Date }): DetectedOpportunity[] {
  const now = input.now ?? new Date();
  const out: DetectedOpportunity[] = [];
  const recent = input.orders.filter((o) => daysBetween(o.orderedOn, now) <= 365);
  const byItem = new Map<string, PoRow[]>();
  for (const o of recent) byItem.set(o.item, [...(byItem.get(o.item) ?? []), o]);

  for (const [item, rows] of byItem) {
    // 1. Same item bought by different departments at different prices.
    const byDept = new Map<string, PoRow[]>();
    for (const r of rows) byDept.set(r.department, [...(byDept.get(r.department) ?? []), r]);
    if (byDept.size >= 2) {
      const deptAvg = [...byDept.entries()].map(([d, rs]) => ({
        dept: d,
        avg: rs.reduce((a, r) => a + r.unitPrice * r.quantity, 0) / rs.reduce((a, r) => a + r.quantity, 0),
        qty: annualizedQuantity(rs, now),
        rows: rs,
      }));
      const best = deptAvg.reduce((a, b) => (b.avg < a.avg ? b : a));
      const savings = deptAvg.filter((d) => d !== best).reduce((a, d) => a + (d.avg - best.avg) * d.qty, 0);
      const spread = (Math.max(...deptAvg.map((d) => d.avg)) - best.avg) / best.avg;
      if (spread > 0.03 && savings > 1000) {
        out.push({
          detectionKey: `variance:${item}`,
          kind: "price_variance",
          title: `${item}: departments paying different prices`,
          description: `${byDept.size} departments buy ${item} at prices up to ${(spread * 100).toFixed(1)}% apart.`,
          supplierId: null,
          evidence: deptAvg.map((d) => ({ label: d.dept, value: `${money(d.avg)} avg · ${d.rows.length} orders`, ref: d.rows.map((r) => r.poNumber).join(", ") })),
          baseline: deptAvg.filter((d) => d !== best).map((d) => `${d.dept} at ${money(d.avg)}`).join("; "),
          alternative: `All departments at ${best.dept}'s ${money(best.avg)}`,
          estimatedAnnualSavings: round2(savings),
          methodology: "Σ over departments of (department volume-weighted average price − lowest department average) × that department's annualized quantity from the last 12 months of purchase orders.",
          confidence: rows.length >= 6 ? "high" : "medium",
          risks: "Price differences may reflect different specifications, order sizes or delivery locations. Confirm item equivalence first.",
          recommendedAction: `Negotiate a single price for ${item} across departments, starting from ${money(best.avg)}.`,
          approvalRequired: "Procurement manager review before contacting suppliers.",
        });
      }
    }

    // 2. Price increase from the same supplier over time.
    const bySupplier = new Map<string, PoRow[]>();
    for (const r of rows) bySupplier.set(r.supplierId, [...(bySupplier.get(r.supplierId) ?? []), r]);
    // Compare like with like: same supplier, same department (departments may buy different pack sizes).
    const bySupplierDept = new Map<string, PoRow[]>();
    for (const r of rows) bySupplierDept.set(`${r.supplierId}|${r.department}`, [...(bySupplierDept.get(`${r.supplierId}|${r.department}`) ?? []), r]);
    for (const [key, rs] of bySupplierDept) {
      const supplierId = key.split("|")[0];
      if (rs.length < 3) continue;
      const sorted = [...rs].sort((a, b) => a.orderedOn.localeCompare(b.orderedOn));
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const rise = (last.unitPrice - first.unitPrice) / first.unitPrice;
      if (rise > 0.04) {
        const qty = annualizedQuantity(rs, now);
        const savings = (last.unitPrice - first.unitPrice) * qty;
        out.push({
          detectionKey: `increase:${supplierId}:${item}`,
          kind: "price_increase",
          title: `${first.supplierName} raised ${item} prices ${(rise * 100).toFixed(1)}%`,
          description: `Unit price rose from ${money(first.unitPrice)} to ${money(last.unitPrice)} between ${first.orderedOn} and ${last.orderedOn}.`,
          supplierId,
          evidence: sorted.map((r) => ({ label: r.poNumber, value: `${money(r.unitPrice)} on ${r.orderedOn}` })),
          baseline: `${money(last.unitPrice)} per unit`,
          alternative: `Return to ${money(first.unitPrice)} per unit`,
          estimatedAnnualSavings: round2(savings),
          methodology: "(latest unit price − earliest unit price in the last 12 months) × annualized quantity from purchase orders.",
          confidence: "medium",
          risks: "Input costs may have genuinely risen; full reversal is unlikely. Treat as an upper bound.",
          recommendedAction: `Open a renegotiation with ${first.supplierName} using the price history as evidence.`,
          approvalRequired: "Buyer may start a Copilot-mode negotiation; any new price needs approval.",
        });
      }
    }

    // 3. Order consolidation: many small orders of the same item from one supplier.
    for (const [supplierId, rs] of bySupplier) {
      const totalShipping = rs.reduce((a, r) => a + r.shipping, 0);
      const totalValue = rs.reduce((a, r) => a + r.quantity * r.unitPrice, 0);
      // Only worthwhile when freight is a material share of order value.
      if (rs.length >= 6 && totalShipping > 0 && totalShipping / totalValue > 0.05) {
        const perOrder = totalShipping / rs.length;
        const consolidatedOrders = Math.ceil(rs.length / 3);
        const savings = (rs.length - consolidatedOrders) * perOrder * (365 / Math.max(90, daysBetween(rs.map((r) => r.orderedOn).sort()[0], now)));
        if (savings > 500) {
          out.push({
            detectionKey: `consolidate:${supplierId}:${item}`,
            kind: "consolidation",
            title: `Consolidate ${item} orders with ${rs[0].supplierName}`,
            description: `${rs.length} separate orders in 12 months, averaging ${money(perOrder)} shipping each.`,
            supplierId,
            evidence: [
              { label: "Orders", value: String(rs.length) },
              { label: "Shipping paid", value: usd0(totalShipping) },
              { label: "Average order size", value: `${Math.round(rs.reduce((a, r) => a + r.quantity, 0) / rs.length).toLocaleString()} units` },
            ],
            baseline: `${rs.length} orders/yr`,
            alternative: `${consolidatedOrders} orders/yr (combine every three)`,
            estimatedAnnualSavings: round2(savings),
            methodology: "(current orders − orders after combining every three) × average shipping per order, annualized. Excludes any volume discount.",
            confidence: "medium",
            risks: "Larger, less frequent orders increase inventory holding cost and storage needs.",
            recommendedAction: "Move to a scheduled monthly or quarterly blanket order.",
            approvalRequired: "Operations sign-off on inventory levels.",
          });
        }
      }
    }

    // 4. Alternative supplier quoted lower than current price.
    const latest = [...rows].sort((a, b) => b.orderedOn.localeCompare(a.orderedOn))[0];
    const cheaper = input.quotes.filter((q) => q.item === item && q.supplierId !== latest.supplierId && q.unitPrice < latest.unitPrice * 0.97);
    if (cheaper.length) {
      const best = cheaper.reduce((a, b) => (b.unitPrice < a.unitPrice ? b : a));
      const qty = annualizedQuantity(rows, now);
      out.push({
        detectionKey: `alternative:${item}:${best.supplierId}`,
        kind: "alternative_supplier",
        title: `${best.supplierName} quoted ${item} below current price`,
        description: `A recorded quotation of ${money(best.unitPrice)} compares with ${money(latest.unitPrice)} paid to ${latest.supplierName}.`,
        supplierId: best.supplierId,
        evidence: [
          { label: "Current price", value: `${money(latest.unitPrice)} (${latest.poNumber})` },
          { label: "Alternative quote", value: `${money(best.unitPrice)} received ${best.receivedAt.slice(0, 10)}` },
          { label: "Annualized volume", value: `${Math.round(qty).toLocaleString()} units` },
        ],
        baseline: `${money(latest.unitPrice)} from ${latest.supplierName}`,
        alternative: `${money(best.unitPrice)} from ${best.supplierName}`,
        estimatedAnnualSavings: round2((latest.unitPrice - best.unitPrice) * qty),
        methodology: "(current unit price − lowest alternative quoted unit price) × annualized quantity. Excludes switching, qualification and landed-cost differences.",
        confidence: "medium",
        risks: "Switching suppliers needs qualification, first-article inspection and may affect delivery reliability.",
        recommendedAction: `Qualify ${best.supplierName} and use the quote as leverage with ${latest.supplierName}.`,
        approvalRequired: "Supplier qualification and procurement manager approval.",
      });
    }
  }

  // 5. Contract renewals approaching — especially automatic ones.
  for (const c of input.contracts) {
    if (!c.endDate) continue;
    const days = daysBetween(now, c.endDate);
    if (days >= 0 && days <= 120) {
      const savings = c.value ? c.value * 0.04 : 0;
      out.push({
        detectionKey: `renewal:${c.id}`,
        kind: "renewal",
        title: `${c.title} ends in ${days} days`,
        description: c.autoRenewal
          ? `Renews automatically unless notice is given${c.renewalNoticeDays ? ` ${c.renewalNoticeDays} days before expiry` : ""}.`
          : "Expires soon; plan renegotiation or re-sourcing.",
        supplierId: c.supplierId,
        evidence: [
          { label: "End date", value: c.endDate },
          { label: "Auto-renewal", value: c.autoRenewal ? "Yes" : c.autoRenewal === false ? "No" : "Not stated" },
          { label: "Annual value", value: c.value ? usd0(c.value) : "Unknown" },
        ],
        baseline: c.value ? `${usd0(c.value)} at current terms` : "Current terms",
        alternative: "Renegotiated or re-sourced terms",
        estimatedAnnualSavings: round2(savings),
        methodology: "4% of contract annual value — a conservative planning assumption for a competitive renewal, not a market benchmark. Shown as $0 when value is unknown.",
        confidence: "low",
        risks: c.autoRenewal ? "Missing the notice window renews the contract on current terms." : "Short runway limits sourcing options.",
        recommendedAction: "Review contract performance and issue an RFQ or renegotiation before the notice deadline.",
        approvalRequired: "Contract owner decision on renew, renegotiate or re-source.",
      });
    }
  }

  // 6. Deteriorating supplier performance.
  const perfBySupplier = new Map<string, PerformanceRow[]>();
  for (const p of input.performance) perfBySupplier.set(p.supplierId, [...(perfBySupplier.get(p.supplierId) ?? []), p]);
  for (const [supplierId, ps] of perfBySupplier) {
    const sorted = [...ps].sort((a, b) => a.period.localeCompare(b.period));
    if (sorted.length < 3) continue;
    const last3 = sorted.slice(-3);
    const earlier = sorted.slice(0, -3);
    const recentOnTime = last3.reduce((a, p) => a + p.onTimeRate, 0) / 3;
    const prior = earlier.length ? earlier.reduce((a, p) => a + p.onTimeRate, 0) / earlier.length : last3[0].onTimeRate;
    const declining = last3[0].onTimeRate > last3[1].onTimeRate && last3[1].onTimeRate > last3[2].onTimeRate;
    if (recentOnTime < 0.9 && (declining || prior - recentOnTime > 0.05)) {
      out.push({
        detectionKey: `performance:${supplierId}`,
        kind: "performance",
        title: `${sorted[0].supplierName} delivery reliability is falling`,
        description: `On-time delivery averaged ${(recentOnTime * 100).toFixed(0)}% over the last three periods versus ${(prior * 100).toFixed(0)}% before.`,
        supplierId,
        evidence: last3.map((p) => ({ label: p.period, value: `${(p.onTimeRate * 100).toFixed(0)}% on time · ${(p.defectRate * 100).toFixed(1)}% defects` })),
        baseline: `${(recentOnTime * 100).toFixed(0)}% on time`,
        alternative: "≥ 95% on time via corrective action or secondary supplier",
        estimatedAnnualSavings: 0,
        methodology: "Risk opportunity — savings are not estimated. Trend computed from monthly supplier performance records.",
        confidence: declining ? "high" : "medium",
        risks: "Continued late deliveries can stop production lines.",
        recommendedAction: "Request a corrective action plan and qualify a secondary supplier.",
        approvalRequired: "Procurement manager review.",
      });
    }
  }

  return out.sort((a, b) => b.estimatedAnnualSavings - a.estimatedAnnualSavings);
}
