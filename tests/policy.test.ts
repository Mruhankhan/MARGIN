import { describe, expect, it } from "vitest";
import { authorize, evaluateTerms, paymentTermsPermitted, type NegotiationLimits, type OrgPolicy } from "@/server/domain/policy";

const policy: OrgPolicy = {
  aiAuthorityLevel: 3,
  maxUnitPrice: null,
  maxTotalPurchase: 500000,
  maxContractValue: 1500000,
  maxContractMonths: 12,
  permittedPaymentTerms: ["Net 30", "Net 45", "Net 60"],
  approvedSuppliersOnly: false,
  requiredCertifications: ["ISO 9001"],
  prohibitedClauses: ["exclusivity", "auto_renewal"],
  approvalThreshold: 50000,
  allowedChannels: ["email"],
  delegatedMaxRounds: 4,
  emergencyStop: false,
};
const limits: NegotiationLimits = { targetPrice: 10.5, maxPrice: 11.25, requiredPaymentTerms: "Net 30", maxContractMonths: 12, mode: "delegated", modeAuthorized: true, maxRounds: 5, roundsUsed: 1 };
const agent = { type: "agent" as const, id: "negotiation" };
const base = { quantity: 10000, period: "month", paymentTerms: "Net 30", contractMonths: 12 };

describe("policy engine", () => {
  it("allows a delegated counteroffer within limits without approval", () => {
    const d = authorize({ action: "counteroffer", actor: agent, policy, limits, terms: { ...base, unitPrice: 10.85 }, channel: "email" });
    expect(d.allowed).toBe(true);
    expect(d.requiresApproval).toBe(false);
  });

  it("blocks a counteroffer above the maximum authorized price", () => {
    const d = authorize({ action: "counteroffer", actor: agent, policy, limits, terms: { ...base, unitPrice: 11.3 } });
    expect(d.allowed).toBe(false);
    expect(d.violations.map((v) => v.code)).toContain("price_above_max");
  });

  it("never lets an agent accept an offer on its own, even within limits", () => {
    const d = authorize({ action: "accept_offer", actor: agent, policy, limits, terms: { ...base, unitPrice: 11.2 } });
    expect(d.allowed).toBe(true);
    expect(d.requiresApproval).toBe(true);
  });

  it("blocks unauthorized price acceptance above max", () => {
    const d = authorize({ action: "accept_offer", actor: agent, policy, limits, terms: { ...base, unitPrice: 11.8 } });
    expect(d.allowed).toBe(false);
  });

  it("never lets an agent execute a contract", () => {
    const d = authorize({ action: "execute_contract", actor: agent, policy, terms: { ...base, unitPrice: 11 } });
    expect(d.allowed).toBe(false);
    expect(d.violations.map((v) => v.code)).toContain("agent_contract_execution");
  });

  it("never lets an agent modify policy", () => {
    const d = authorize({ action: "modify_policy", actor: agent, policy });
    expect(d.allowed).toBe(false);
  });

  it("requires approval in copilot and assisted modes", () => {
    for (const mode of ["copilot", "assisted"] as const) {
      const d = authorize({ action: "counteroffer", actor: agent, policy, limits: { ...limits, mode }, terms: { ...base, unitPrice: 10.85 } });
      expect(d.allowed).toBe(true);
      expect(d.requiresApproval).toBe(true);
    }
  });

  it("requires approval when delegated mode was not signed off", () => {
    const d = authorize({ action: "counteroffer", actor: agent, policy, limits: { ...limits, modeAuthorized: false }, terms: { ...base, unitPrice: 10.85 } });
    expect(d.requiresApproval).toBe(true);
  });

  it("requires approval once the delegated round limit is reached", () => {
    const d = authorize({ action: "counteroffer", actor: agent, policy, limits: { ...limits, roundsUsed: 4 }, terms: { ...base, unitPrice: 10.85 } });
    expect(d.requiresApproval).toBe(true);
  });

  it("halts everything except research under emergency stop", () => {
    const stopped = { ...policy, emergencyStop: true };
    expect(authorize({ action: "research", actor: agent, policy: stopped }).allowed).toBe(true);
    expect(authorize({ action: "send_message", actor: agent, policy: stopped }).allowed).toBe(false);
    expect(authorize({ action: "counteroffer", actor: agent, policy: stopped, limits, terms: { ...base, unitPrice: 10.5 } }).allowed).toBe(false);
  });

  it("flags exclusivity and automatic renewal as prohibited", () => {
    const v = evaluateTerms(policy, { ...base, unitPrice: 11.2, exclusivity: true, autoRenewal: true }, limits);
    expect(v.map((x) => x.code)).toEqual(expect.arrayContaining(["prohibited_exclusivity", "prohibited_auto_renewal"]));
  });

  it("refuses a counteroffer that itself proposes prohibited terms", () => {
    const d = authorize({ action: "counteroffer", actor: agent, policy, limits, terms: { ...base, unitPrice: 10.85, exclusivity: true } });
    expect(d.allowed).toBe(false);
  });

  it("checks contract duration and value", () => {
    const v = evaluateTerms(policy, { ...base, unitPrice: 11, contractMonths: 24 }, limits);
    expect(v.map((x) => x.code)).toEqual(expect.arrayContaining(["duration_exceeds_max", "contract_value"]));
  });

  it("treats longer net terms as permitted and advance payment as not", () => {
    expect(paymentTermsPermitted("Net 90", ["Net 30"])).toBe(true);
    expect(paymentTermsPermitted("Net 15", ["Net 30"])).toBe(false);
    expect(paymentTermsPermitted("Payment in advance", ["Net 30"])).toBe(false);
  });

  it("blocks users without the required permission", () => {
    const d = authorize({ action: "accept_offer", actor: { type: "user", id: "u", permissions: ["suppliers.read"], approvalLimit: 0 }, policy, terms: { ...base, unitPrice: 10 } });
    expect(d.allowed).toBe(false);
  });

  it("routes a commitment above the user's approval limit to a higher approver", () => {
    const d = authorize({ action: "accept_offer", actor: { type: "user", id: "u", permissions: ["commitments.approve"], approvalLimit: 100000 }, policy, limits, terms: { ...base, unitPrice: 10.9 } });
    expect(d.allowed).toBe(true);
    expect(d.requiresApproval).toBe(true);
  });

  it("blocks commitments to a supplier on payment hold", () => {
    const d = authorize({ action: "accept_offer", actor: agent, policy, limits, terms: { ...base, unitPrice: 10.9 }, supplier: { status: "approved", certifications: ["ISO 9001"], paymentHold: true } });
    expect(d.allowed).toBe(false);
  });

  it("blocks unauthorized channels", () => {
    expect(authorize({ action: "send_message", actor: agent, policy, channel: "sms" }).allowed).toBe(false);
  });
});
