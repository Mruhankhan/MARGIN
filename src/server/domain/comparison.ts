/**
 * Proposal comparison — normalizes quotations into comparable landed cost and
 * a transparent multi-factor ranking. It never silently picks the cheapest offer:
 * every row lists what is missing and which trade-offs drive the ranking.
 */
import { round2 } from "@/shared/money";
import { paymentDays } from "./policy";

export interface QuoteInput {
  id: string;
  supplierId: string;
  supplierName: string;
  supplierRisk: string;
  unitPrice: number | null;
  quantity: number | null;
  shipping: number | null;
  taxesFees: number | null;
  moq: number | null;
  paymentTerms: string | null;
  deliveryDays: number | null;
  warrantyMonths: number | null;
  certifications: string[];
  conditions: string;
}

export interface Requirement {
  quantity: number;
  maxLeadTimeDays: number | null;
  requiredCertifications: string[];
  budgetTotal: number | null;
}

export interface ComparedQuote extends QuoteInput {
  landedCost: number | null;
  landedUnitCost: number | null;
  missing: string[];
  issues: string[];
  strengths: string[];
  factorScores: Record<string, number | null>;
  score: number | null;
  rank: number | null;
}

export const COMPARISON_WEIGHTS = { cost: 0.45, delivery: 0.2, terms: 0.1, quality: 0.15, risk: 0.1 } as const;

const REQUIRED_FIELDS: [keyof QuoteInput, string][] = [
  ["unitPrice", "unit price"],
  ["shipping", "shipping cost"],
  ["taxesFees", "taxes and fees"],
  ["paymentTerms", "payment terms"],
  ["deliveryDays", "delivery time"],
  ["warrantyMonths", "warranty"],
  ["moq", "minimum order quantity"],
];

export function landedCost(q: QuoteInput, quantity: number): number | null {
  if (q.unitPrice == null) return null;
  if (q.shipping == null || q.taxesFees == null) return null; // incomplete: do not guess
  return round2(q.unitPrice * quantity + q.shipping + q.taxesFees);
}

export function compareQuotes(quotes: QuoteInput[], req: Requirement): ComparedQuote[] {
  const rows: ComparedQuote[] = quotes.map((q) => {
    const missing = REQUIRED_FIELDS.filter(([k]) => q[k] == null || q[k] === "").map(([, label]) => label);
    const lc = landedCost(q, req.quantity);
    const issues: string[] = [];
    const strengths: string[] = [];
    if (q.moq != null && q.moq > req.quantity) issues.push(`MOQ ${q.moq.toLocaleString()} exceeds required quantity.`);
    if (req.maxLeadTimeDays != null && q.deliveryDays != null && q.deliveryDays > req.maxLeadTimeDays) issues.push(`Delivery ${q.deliveryDays} days exceeds the ${req.maxLeadTimeDays}-day requirement.`);
    const missingCerts = req.requiredCertifications.filter((c) => !q.certifications.includes(c));
    if (missingCerts.length) issues.push(`Missing required certification: ${missingCerts.join(", ")}.`);
    if (req.budgetTotal != null && lc != null && lc > req.budgetTotal) issues.push("Landed cost exceeds budget.");
    if (/exclusiv/i.test(q.conditions)) issues.push("Requests exclusivity.");
    if (/auto(matic)?[- ]?renew/i.test(q.conditions)) issues.push("Includes automatic renewal.");
    if (q.supplierRisk === "high") issues.push("Supplier risk classified high.");
    const pd = paymentDays(q.paymentTerms);
    if (pd != null && pd < 30) issues.push(`Payment terms (${q.paymentTerms}) shorter than Net 30.`);
    if (pd != null && pd >= 45) strengths.push(`Favourable payment terms (${q.paymentTerms}).`);
    if (q.warrantyMonths != null && q.warrantyMonths >= 24) strengths.push(`${q.warrantyMonths}-month warranty.`);
    return {
      ...q,
      landedCost: lc,
      landedUnitCost: lc != null ? round2(lc / req.quantity) : null,
      missing,
      issues,
      strengths,
      factorScores: {},
      score: null,
      rank: null,
    };
  });

  const costs = rows.map((r) => r.landedUnitCost).filter((x): x is number => x != null);
  const days = rows.map((r) => r.deliveryDays).filter((x): x is number => x != null);
  const minCost = Math.min(...costs);
  const maxCost = Math.max(...costs);
  const minDays = Math.min(...days);
  const maxDays = Math.max(...days);
  const scale = (v: number, lo: number, hi: number, invert: boolean) => (hi === lo ? 1 : invert ? (hi - v) / (hi - lo) : (v - lo) / (hi - lo));

  for (const r of rows) {
    const f: Record<string, number | null> = {
      cost: r.landedUnitCost != null && costs.length ? 0.4 + 0.6 * scale(r.landedUnitCost, minCost, maxCost, true) : null,
      delivery: r.deliveryDays != null && days.length ? 0.4 + 0.6 * scale(r.deliveryDays, minDays, maxDays, true) : null,
      terms: paymentDays(r.paymentTerms) != null ? Math.min(1, Math.max(0, (paymentDays(r.paymentTerms)! + 15) / 75)) : null,
      quality: req.requiredCertifications.length
        ? req.requiredCertifications.filter((c) => r.certifications.includes(c)).length / req.requiredCertifications.length
        : r.certifications.length ? 1 : 0.5,
      risk: r.supplierRisk === "low" ? 1 : r.supplierRisk === "medium" ? 0.6 : r.supplierRisk === "high" ? 0.2 : null,
    };
    r.factorScores = f;
    let wsum = 0;
    let total = 0;
    for (const [k, w] of Object.entries(COMPARISON_WEIGHTS)) {
      const val = f[k];
      if (val == null) continue;
      wsum += w;
      total += w * val;
    }
    // Quotes missing price or landed cost cannot be ranked fairly.
    r.score = r.landedCost == null || wsum < 0.5 ? null : round2((total / wsum) * 100) - r.issues.length * 4;
  }
  const ranked = rows.filter((r) => r.score != null).sort((a, b) => b.score! - a.score!);
  ranked.forEach((r, i) => (r.rank = i + 1));
  return rows.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
}

export function comparisonSummary(rows: ComparedQuote[]): string {
  const ranked = rows.filter((r) => r.rank != null);
  if (!ranked.length) return "No proposal has enough information to compare on landed cost yet.";
  const top = ranked[0];
  const cheapest = [...ranked].sort((a, b) => a.landedCost! - b.landedCost!)[0];
  const parts = [`${top.supplierName} ranks first overall (score ${top.score!.toFixed(0)}).`];
  if (cheapest.id !== top.id) {
    parts.push(`${cheapest.supplierName} has the lowest landed cost but ranks lower because: ${cheapest.issues.join(" ") || "of weaker delivery, terms or risk factors."}`);
  }
  const incomplete = rows.filter((r) => r.missing.length);
  if (incomplete.length) parts.push(`${incomplete.length} proposal(s) are missing information; request it before awarding.`);
  return parts.join(" ");
}
