/**
 * Negotiation state machine and concession strategy — deterministic.
 * The Negotiation Agent may phrase messages, but prices, limits and state
 * transitions are computed here and re-checked by the policy engine.
 */
import { round2, periodsPerYear } from "@/shared/money";
import { evaluateTerms, type CommercialTerms, type NegotiationLimits, type OrgPolicy, type Violation } from "./policy";

export const NEGOTIATION_STATUSES = [
  "draft",
  "active",
  "awaiting_approval",
  "awaiting_supplier",
  "escalated",
  "agreed",
  "approved",
  "closed",
  "cancelled",
] as const;
export type NegotiationStatus = (typeof NEGOTIATION_STATUSES)[number];

export type NegotiationEvent =
  | "start"
  | "request_send_approval"
  | "send_counter"
  | "send_rejected"
  | "supplier_responded"
  | "escalate"
  | "resolve_escalation"
  | "reach_agreement"
  | "approve_agreement"
  | "reject_agreement"
  | "close"
  | "cancel";

const TRANSITIONS: Record<NegotiationStatus, Partial<Record<NegotiationEvent, NegotiationStatus>>> = {
  draft: { start: "active", cancel: "cancelled" },
  active: {
    request_send_approval: "awaiting_approval",
    send_counter: "awaiting_supplier",
    supplier_responded: "active",
    escalate: "escalated",
    reach_agreement: "agreed",
    cancel: "cancelled",
  },
  awaiting_approval: { send_counter: "awaiting_supplier", send_rejected: "active", escalate: "escalated", cancel: "cancelled" },
  awaiting_supplier: { supplier_responded: "active", escalate: "escalated", cancel: "cancelled" },
  escalated: { resolve_escalation: "active", reach_agreement: "agreed", cancel: "cancelled" },
  agreed: { approve_agreement: "approved", reject_agreement: "active", escalate: "escalated", cancel: "cancelled" },
  approved: { close: "closed" },
  closed: {},
  cancelled: {},
};

export class InvalidTransitionError extends Error {
  constructor(public from: NegotiationStatus, public event: NegotiationEvent) {
    super(`Cannot ${event.replace(/_/g, " ")} while the negotiation is ${from.replace(/_/g, " ")}.`);
  }
}

export function transition(from: NegotiationStatus, event: NegotiationEvent): NegotiationStatus {
  const to = TRANSITIONS[from]?.[event];
  if (!to) throw new InvalidTransitionError(from, event);
  return to;
}

export function canTransition(from: NegotiationStatus, event: NegotiationEvent): boolean {
  return Boolean(TRANSITIONS[from]?.[event]);
}

export interface NegotiationSnapshot {
  baselinePrice: number | null;
  initialOffer: number;
  targetPrice: number;
  maxPrice: number;
  quantity: number;
  quantityPeriod: string;
  supplierPrice: number | null;
  ourLastOffer: number | null;
  roundsUsed: number;
  maxRounds: number;
  supplierHistory: number[]; // supplier prices in order
  supplierTerms: CommercialTerms;
}

export interface CounterProposal {
  price: number;
  rationale: string;
  evidence: string[];
  remainingAuthorityPerUnit: number;
  remainingAuthorityAnnual: number;
}

export type Recommendation =
  | { kind: "counter"; proposal: CounterProposal; summary: string }
  | { kind: "accept"; price: number; summary: string; violations: Violation[] }
  | { kind: "escalate"; summary: string; violations: Violation[] }
  | { kind: "wait"; summary: string };

const roundTo = (n: number, step = 0.05) => round2(Math.round(n / step) * step);

export function annualUnits(s: Pick<NegotiationSnapshot, "quantity" | "quantityPeriod">): number {
  return s.quantity * periodsPerYear(s.quantityPeriod);
}

/** Opening anchor: slightly below target, never below zero, never above max. */
export function openingAnchor(s: NegotiationSnapshot): number {
  const supplier = s.supplierPrice ?? s.initialOffer;
  const gap = Math.max(0, supplier - s.targetPrice);
  return Math.min(s.maxPrice, Math.max(0.01, roundTo(s.targetPrice - gap * 0.1)));
}

/**
 * Next counteroffer: close a shrinking share of the gap each round, so concessions
 * decline over time (a signal of approaching our limit). Never exceeds the
 * maximum authorized price or the supplier's own current price.
 */
export function proposeCounter(s: NegotiationSnapshot): CounterProposal {
  const supplier = s.supplierPrice ?? s.initialOffer;
  const annual = annualUnits(s);
  let price: number;
  let rationale: string;
  if (s.ourLastOffer == null) {
    price = openingAnchor(s);
    rationale = `Open just below the $${s.targetPrice.toFixed(2)} target to leave room for structured concessions.`;
  } else {
    const ceiling = Math.min(s.maxPrice, supplier);
    const share = [0.4, 0.33, 0.25, 0.2, 0.15][Math.min(s.roundsUsed, 4)];
    price = roundTo(s.ourLastOffer + (ceiling - s.ourLastOffer) * share);
    if (price <= s.ourLastOffer) price = round2(s.ourLastOffer + 0.05);
    rationale = `Concede ${Math.round(share * 100)}% of the remaining gap; concession size declines each round.`;
  }
  price = Math.min(price, s.maxPrice, supplier);
  price = round2(price);
  const evidence: string[] = [];
  if (s.baselinePrice != null) evidence.push(`Current supplier price: $${s.baselinePrice.toFixed(2)}.`);
  evidence.push(`Supplier position: $${supplier.toFixed(2)}.`);
  if (s.supplierHistory.length >= 2) {
    const first = s.supplierHistory[0];
    const last = s.supplierHistory[s.supplierHistory.length - 1];
    evidence.push(`Supplier has moved $${(first - last).toFixed(2)} (${(((first - last) / first) * 100).toFixed(1)}%) since opening.`);
  }
  return {
    price,
    rationale,
    evidence,
    remainingAuthorityPerUnit: round2(s.maxPrice - price),
    remainingAuthorityAnnual: round2((s.maxPrice - price) * annual),
  };
}

/** Recommend the next step after the supplier's latest position. */
export function recommend(s: NegotiationSnapshot, policy: OrgPolicy, limits: NegotiationLimits): Recommendation {
  const supplier = s.supplierPrice;
  if (supplier == null) return { kind: "wait", summary: "Waiting for the supplier's first position." };

  const termViolations = evaluateTerms(policy, { ...s.supplierTerms, unitPrice: Math.min(supplier, s.maxPrice), quantity: s.quantity, period: s.quantityPeriod }, limits)
    .filter((v) => v.code !== "price_above_max");

  if (termViolations.length) {
    return {
      kind: "escalate",
      summary: "The supplier's terms include conditions outside company policy. A person must decide before the negotiation continues.",
      violations: termViolations,
    };
  }

  if (supplier <= s.targetPrice) {
    return { kind: "accept", price: supplier, summary: `Supplier is at or below target ($${s.targetPrice.toFixed(2)}). Recommend accepting, subject to approval.`, violations: [] };
  }

  const roundsLeft = s.maxRounds - s.roundsUsed;
  const hist = s.supplierHistory;
  const lastMove = hist.length >= 2 ? (hist[hist.length - 2] - hist[hist.length - 1]) / hist[hist.length - 2] : 1;

  if (supplier <= s.maxPrice) {
    if (roundsLeft <= 0 || lastMove < 0.01) {
      return {
        kind: "accept",
        price: supplier,
        summary: `Supplier is within authority ($${supplier.toFixed(2)} ≤ $${s.maxPrice.toFixed(2)}) and further movement looks unlikely. Recommend accepting, subject to approval.`,
        violations: [],
      };
    }
    return { kind: "counter", proposal: proposeCounter(s), summary: "Supplier is within authority but still above target. One more counter is likely to improve the price." };
  }

  if (roundsLeft <= 0) {
    return {
      kind: "escalate",
      summary: `Round limit reached with the supplier at $${supplier.toFixed(2)}, above the $${s.maxPrice.toFixed(2)} maximum.`,
      violations: [{ code: "price_above_max", severity: "escalate", message: "Supplier price remains above maximum authorized price." }],
    };
  }
  return { kind: "counter", proposal: proposeCounter(s), summary: "Supplier is above our maximum. Continue with a measured counter." };
}

export function savingsVsBaseline(s: Pick<NegotiationSnapshot, "baselinePrice" | "quantity" | "quantityPeriod">, price: number | null): number | null {
  if (s.baselinePrice == null || price == null) return null;
  return round2((s.baselinePrice - price) * annualUnits(s));
}
