import { describe, expect, it } from "vitest";
import { compareQuotes, landedCost, type QuoteInput } from "@/server/domain/comparison";
import { extractQuote } from "@/server/domain/quotes";
import { scoreSupplier } from "@/server/domain/scoring";
import { detectOpportunities } from "@/server/domain/opportunities";

const q = (o: Partial<QuoteInput>): QuoteInput => ({
  id: "q", supplierId: "s", supplierName: "S", supplierRisk: "low", unitPrice: 10, quantity: 1000, shipping: 100, taxesFees: 0, moq: 100,
  paymentTerms: "Net 30", deliveryDays: 10, warrantyMonths: 12, certifications: ["ISO 9001"], conditions: "", ...o,
});
const req = { quantity: 1000, maxLeadTimeDays: 30, requiredCertifications: ["ISO 9001"], budgetTotal: 20000 };

describe("proposal comparison", () => {
  it("calculates landed cost only when shipping and taxes are known", () => {
    expect(landedCost(q({ unitPrice: 11.8, shipping: 650, taxesFees: 0 }), 10000)).toBe(118650);
    expect(landedCost(q({ taxesFees: null }), 1000)).toBeNull();
  });

  it("highlights missing information and does not rank incomplete quotes", () => {
    const rows = compareQuotes([q({ id: "a" }), q({ id: "b", taxesFees: null, warrantyMonths: null })], req);
    const b = rows.find((r) => r.id === "b")!;
    expect(b.missing).toEqual(expect.arrayContaining(["taxes and fees", "warranty"]));
    expect(b.rank).toBeNull();
  });

  it("does not automatically choose the cheapest proposal", () => {
    const rows = compareQuotes(
      [
        q({ id: "cheap", supplierName: "Cheap", unitPrice: 9, supplierRisk: "high", certifications: [], deliveryDays: 55, paymentTerms: "Payment in advance", moq: 20000 }),
        q({ id: "solid", supplierName: "Solid", unitPrice: 10 }),
      ],
      req,
    );
    expect(rows[0].id).toBe("solid");
    expect(rows.find((r) => r.id === "cheap")!.issues.length).toBeGreaterThan(2);
  });
});

describe("quotation extraction", () => {
  it("extracts terms from supplier text and leaves unknowns null", () => {
    const e = extractQuote("We quote $11.45 per unit for 10,000 units. Shipping $650. Payment terms Net 45. Lead time 3 weeks. 24 month warranty. ISO 9001 certified. MOQ 5,000.");
    expect(e.unitPrice).toBe(11.45);
    expect(e.shipping).toBe(650);
    expect(e.paymentTerms).toBe("Net 45");
    expect(e.deliveryDays).toBe(21);
    expect(e.warrantyMonths).toBe(24);
    expect(e.moq).toBe(5000);
    expect(e.certifications).toContain("ISO 9001");
    expect(e.taxesFees).toBeNull();
  });
});

describe("supplier scoring", () => {
  it("excludes missing factors and reports coverage", () => {
    const s = scoreSupplier([
      { factor: "price", value: 80, provenance: "verified", source: "x", recordedAt: "2026-01-01" },
      { factor: "delivery", value: 60, provenance: "verified", source: "x", recordedAt: "2026-01-01" },
    ]);
    expect(s.total).toBeCloseTo(71.11, 1);
    expect(s.coverage).toBeLessThan(0.5);
    expect(s.lowConfidence).toBe(true);
  });

  it("prefers verified facts over AI estimates", () => {
    const s = scoreSupplier([
      { factor: "quality", value: 40, provenance: "ai_estimate", source: "ai", recordedAt: "2026-02-01" },
      { factor: "quality", value: 90, provenance: "verified", source: "inspection", recordedAt: "2026-01-01" },
    ]);
    expect(s.factors.find((f) => f.factor === "quality")!.value).toBe(90);
  });
});

describe("opportunity detection", () => {
  const now = new Date("2026-06-01");
  const po = (i: number, o: Partial<{ dept: string; price: number; supplier: string; days: number }>) => ({
    id: `p${i}`, poNumber: `PO-${i}`, supplierId: o.supplier ?? "s1", supplierName: "S1", item: "Widget", category: "c", department: o.dept ?? "A",
    quantity: 1000, unitPrice: o.price ?? 1, shipping: 0, orderedOn: new Date(now.getTime() - (o.days ?? i * 20) * 86_400_000).toISOString().slice(0, 10),
  });
  it("detects departments paying different prices with evidence and methodology", () => {
    const orders = [...[1, 2, 3].map((i) => po(i, { dept: "A", price: 1.0 })), ...[4, 5, 6].map((i) => po(i, { dept: "B", price: 1.2 }))];
    const out = detectOpportunities({ orders: orders.map((o) => ({ ...o, quantity: 10000 })), quotes: [], contracts: [], performance: [], now });
    const v = out.find((o) => o.kind === "price_variance")!;
    expect(v).toBeTruthy();
    expect(v.estimatedAnnualSavings).toBeGreaterThan(0);
    expect(v.evidence.length).toBe(2);
    expect(v.methodology).toMatch(/annualized/);
  });
  it("produces nothing from no data (never fabricates)", () => {
    expect(detectOpportunities({ orders: [], quotes: [], contracts: [], performance: [], now })).toEqual([]);
  });
});
