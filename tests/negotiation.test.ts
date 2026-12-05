import { describe, expect, it } from "vitest";
import { canTransition, proposeCounter, recommend, savingsVsBaseline, transition, InvalidTransitionError, type NegotiationSnapshot } from "@/server/domain/negotiation";
import type { NegotiationLimits, OrgPolicy } from "@/server/domain/policy";

const policy: OrgPolicy = {
  aiAuthorityLevel: 3, maxUnitPrice: null, maxTotalPurchase: 500000, maxContractValue: 1500000, maxContractMonths: 12,
  permittedPaymentTerms: ["Net 30", "Net 45", "Net 60"], approvedSuppliersOnly: false, requiredCertifications: [], prohibitedClauses: ["exclusivity", "auto_renewal"],
  approvalThreshold: 50000, allowedChannels: ["email"], delegatedMaxRounds: 4, emergencyStop: false,
};
const snap = (o: Partial<NegotiationSnapshot> = {}): NegotiationSnapshot => ({
  baselinePrice: 12, initialOffer: 11.8, targetPrice: 10.5, maxPrice: 11.25, quantity: 10000, quantityPeriod: "month",
  supplierPrice: 11.8, ourLastOffer: null, roundsUsed: 0, maxRounds: 5, supplierHistory: [11.8], supplierTerms: { paymentTerms: "Net 30", contractMonths: 12 }, ...o,
});
const limits = (o: Partial<NegotiationLimits> = {}): NegotiationLimits => ({ targetPrice: 10.5, maxPrice: 11.25, requiredPaymentTerms: "Net 30", maxContractMonths: 12, mode: "assisted", modeAuthorized: true, maxRounds: 5, roundsUsed: 0, ...o });

describe("negotiation engine", () => {
  it("computes the demo scenario savings: $96,000 at $11.20 vs $12.00", () => {
    expect(savingsVsBaseline(snap(), 11.2)).toBe(96000);
  });

  it("opens near the target and never above max", () => {
    const c = proposeCounter(snap());
    expect(c.price).toBeLessThanOrEqual(10.5);
    expect(c.price).toBeGreaterThan(10);
    expect(c.remainingAuthorityPerUnit).toBeGreaterThan(0);
  });

  it("makes declining concessions and respects the maximum", () => {
    let s = snap({ ourLastOffer: 10.4, roundsUsed: 1, supplierPrice: 11.45, supplierHistory: [11.8, 11.45] });
    const c1 = proposeCounter(s);
    s = { ...s, ourLastOffer: c1.price, roundsUsed: 2, supplierPrice: 11.3, supplierHistory: [11.8, 11.45, 11.3] };
    const c2 = proposeCounter(s);
    expect(c1.price).toBeGreaterThan(10.4);
    expect(c2.price - c1.price).toBeLessThan(c1.price - 10.4);
    expect(c2.price).toBeLessThanOrEqual(11.25);
  });

  it("never proposes more than the supplier is already asking", () => {
    const c = proposeCounter(snap({ ourLastOffer: 10.9, roundsUsed: 3, supplierPrice: 10.95, supplierHistory: [11.8, 11.2, 10.95] }));
    expect(c.price).toBeLessThanOrEqual(10.95);
  });

  it("recommends accepting at or below target", () => {
    const r = recommend(snap({ supplierPrice: 10.45, supplierHistory: [11.8, 10.45] }), policy, limits());
    expect(r.kind).toBe("accept");
  });

  it("escalates when the supplier adds exclusivity and automatic renewal", () => {
    const r = recommend(snap({ supplierPrice: 11.2, ourLastOffer: 10.85, roundsUsed: 2, supplierHistory: [11.8, 11.45, 11.2], supplierTerms: { paymentTerms: "Net 30", contractMonths: 12, exclusivity: true, autoRenewal: true } }), policy, limits());
    expect(r.kind).toBe("escalate");
    if (r.kind === "escalate") expect(r.violations.map((v) => v.code)).toEqual(expect.arrayContaining(["prohibited_exclusivity", "prohibited_auto_renewal"]));
  });

  it("escalates when rounds are exhausted above the maximum", () => {
    const r = recommend(snap({ supplierPrice: 11.6, ourLastOffer: 11.0, roundsUsed: 5, supplierHistory: [11.8, 11.6] }), policy, limits({ roundsUsed: 5 }));
    expect(r.kind).toBe("escalate");
  });

  it("escalates on payment terms shorter than required", () => {
    const r = recommend(snap({ supplierPrice: 11.0, supplierTerms: { paymentTerms: "Net 15", contractMonths: 12 } }), policy, limits());
    expect(r.kind).toBe("escalate");
  });

  it("counters when above max with rounds remaining", () => {
    const r = recommend(snap({ supplierPrice: 11.6, ourLastOffer: 10.4, roundsUsed: 1, supplierHistory: [11.8, 11.6] }), policy, limits({ roundsUsed: 1 }));
    expect(r.kind).toBe("counter");
  });

  it("enforces state transitions", () => {
    expect(transition("draft", "start")).toBe("active");
    expect(transition("active", "request_send_approval")).toBe("awaiting_approval");
    expect(transition("awaiting_approval", "send_counter")).toBe("awaiting_supplier");
    expect(transition("awaiting_supplier", "supplier_responded")).toBe("active");
    expect(transition("escalated", "resolve_escalation")).toBe("active");
    expect(transition("agreed", "approve_agreement")).toBe("approved");
    expect(() => transition("draft", "approve_agreement")).toThrow(InvalidTransitionError);
    expect(canTransition("closed", "start")).toBe(false);
    expect(canTransition("awaiting_supplier", "reach_agreement")).toBe(false);
  });
});
