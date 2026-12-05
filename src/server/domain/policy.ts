/**
 * Policy engine — deterministic, LLM-independent.
 *
 * Every consequential action (sending a supplier message, making a counteroffer,
 * accepting a price, executing a contract, issuing a purchase order, changing
 * policy) is evaluated here on the server before it is executed. Agents can only
 * *propose*; this module decides whether the proposal is allowed, needs a human,
 * or is blocked. Nothing an LLM or a supplier document says can change its inputs,
 * because policy is loaded from the database, never from model output.
 */
import { round2, periodsPerYear } from "@/shared/money";

export type AuthorityLevel = 1 | 2 | 3 | 4;

export const AUTHORITY_LEVELS: Record<AuthorityLevel, { name: string; description: string }> = {
  1: { name: "Research", description: "Research suppliers and analyze information. No outbound communication." },
  2: { name: "Communicate", description: "Prepare supplier communications; each send needs an approved draft." },
  3: { name: "Negotiate", description: "Negotiate within signed-off limits in negotiations set to Delegated mode." },
  4: { name: "Commit", description: "Financial commitments still require an authorized human. This level is never granted to the AI." },
};

export type NegotiationMode = "copilot" | "assisted" | "delegated";

export const PROHIBITABLE_CLAUSES = {
  exclusivity: "Exclusivity or sole-source commitment",
  auto_renewal: "Automatic renewal",
  unilateral_price_change: "Supplier may change prices unilaterally",
  unlimited_liability: "Unlimited buyer liability",
  advance_payment: "Payment in advance of delivery",
  minimum_purchase_commitment: "Minimum purchase commitment / take-or-pay",
} as const;
export type ClauseKey = keyof typeof PROHIBITABLE_CLAUSES;

export interface OrgPolicy {
  aiAuthorityLevel: AuthorityLevel;
  maxUnitPrice: number | null;
  maxTotalPurchase: number;
  maxContractValue: number;
  maxContractMonths: number;
  permittedPaymentTerms: string[];
  approvedSuppliersOnly: boolean;
  requiredCertifications: string[];
  prohibitedClauses: ClauseKey[];
  approvalThreshold: number;
  allowedChannels: string[];
  delegatedMaxRounds: number;
  emergencyStop: boolean;
}

export interface CommercialTerms {
  unitPrice?: number | null;
  quantity?: number | null;
  period?: string | null;
  paymentTerms?: string | null;
  contractMonths?: number | null;
  exclusivity?: boolean | null;
  autoRenewal?: boolean | null;
  clauses?: ClauseKey[];
}

export interface NegotiationLimits {
  targetPrice: number;
  maxPrice: number;
  requiredPaymentTerms: string;
  maxContractMonths: number;
  mode: NegotiationMode;
  modeAuthorized: boolean;
  maxRounds: number;
  roundsUsed: number;
}

export type ActionKind =
  | "research"
  | "draft_message"
  | "send_message"
  | "counteroffer"
  | "accept_offer"
  | "execute_contract"
  | "issue_purchase_order"
  | "modify_policy";

export interface Actor {
  type: "agent" | "user";
  id: string;
  permissions?: string[];
  approvalLimit?: number;
}

export interface SupplierContext {
  status: string;
  certifications: string[];
  paymentHold?: boolean;
}

export interface Violation {
  code: string;
  message: string;
  /** block: never allowed. escalate: allowed only with a human decision. */
  severity: "block" | "escalate";
}

export interface Decision {
  action: ActionKind;
  allowed: boolean;
  requiresApproval: boolean;
  requiredPermission: string | null;
  violations: Violation[];
  reasons: string[];
}

/** Agent authority required for each action. Level 4 is reserved for humans. */
const REQUIRED_LEVEL: Record<ActionKind, AuthorityLevel | null> = {
  research: 1,
  draft_message: 1,
  send_message: 2,
  counteroffer: 3,
  accept_offer: null,
  execute_contract: null,
  issue_purchase_order: null,
  modify_policy: null,
};

const USER_PERMISSION: Record<ActionKind, string> = {
  research: "suppliers.read",
  draft_message: "negotiations.manage",
  send_message: "communications.send",
  counteroffer: "negotiations.manage",
  accept_offer: "commitments.approve",
  execute_contract: "contracts.execute",
  issue_purchase_order: "commitments.approve",
  modify_policy: "policies.manage",
};

/** "Net 45" -> 45; "Due on receipt"/"advance" -> 0; unknown -> null. */
export function paymentDays(terms: string | null | undefined): number | null {
  if (!terms) return null;
  const t = terms.toLowerCase();
  if (/advance|prepay|upfront|in advance|cash in advance/.test(t)) return -1;
  if (/receipt|cod|immediate/.test(t)) return 0;
  const m = t.match(/net\s*(\d{1,3})/);
  return m ? Number(m[1]) : null;
}

/** Payment terms are acceptable if listed, or at least as long as the shortest permitted net term. */
export function paymentTermsPermitted(terms: string | null | undefined, permitted: string[]): boolean {
  if (!terms) return false;
  if (permitted.some((p) => p.toLowerCase() === terms.toLowerCase())) return true;
  const days = paymentDays(terms);
  const minimum = Math.min(...permitted.map((p) => paymentDays(p) ?? Number.POSITIVE_INFINITY));
  return days !== null && Number.isFinite(minimum) && days >= minimum;
}

export function annualValue(terms: CommercialTerms): number | null {
  if (terms.unitPrice == null || terms.quantity == null) return null;
  return round2(terms.unitPrice * terms.quantity * periodsPerYear(terms.period ?? "year"));
}

export function contractValue(terms: CommercialTerms): number | null {
  const annual = annualValue(terms);
  if (annual == null) return null;
  const months = terms.contractMonths ?? 12;
  return round2((annual * months) / 12);
}

/** Commercial-term checks shared by counteroffers, acceptances and contracts. */
export function evaluateTerms(policy: OrgPolicy, terms: CommercialTerms, limits?: NegotiationLimits): Violation[] {
  const v: Violation[] = [];
  const price = terms.unitPrice;

  if (limits && price != null && price > limits.maxPrice + 1e-9) {
    v.push({ code: "price_above_max", severity: "block", message: `Unit price $${price.toFixed(2)} exceeds the maximum authorized $${limits.maxPrice.toFixed(2)}.` });
  }
  if (policy.maxUnitPrice != null && price != null && price > policy.maxUnitPrice + 1e-9) {
    v.push({ code: "price_above_org_max", severity: "block", message: `Unit price exceeds the organization ceiling of $${policy.maxUnitPrice.toFixed(2)}.` });
  }

  const months = terms.contractMonths;
  const monthCap = Math.min(policy.maxContractMonths, limits?.maxContractMonths ?? Number.POSITIVE_INFINITY);
  if (months != null && months > monthCap) {
    v.push({ code: "duration_exceeds_max", severity: "escalate", message: `Contract duration of ${months} months exceeds the ${monthCap}-month maximum.` });
  }

  if (terms.paymentTerms) {
    const permitted = limits ? [limits.requiredPaymentTerms, ...policy.permittedPaymentTerms] : policy.permittedPaymentTerms;
    if (!paymentTermsPermitted(terms.paymentTerms, permitted)) {
      v.push({ code: "payment_terms", severity: "escalate", message: `Payment terms "${terms.paymentTerms}" are not permitted (requires ${limits?.requiredPaymentTerms ?? policy.permittedPaymentTerms.join(", ")} or better).` });
    }
  }

  const clauses = new Set<ClauseKey>(terms.clauses ?? []);
  if (terms.exclusivity) clauses.add("exclusivity");
  if (terms.autoRenewal) clauses.add("auto_renewal");
  for (const c of clauses) {
    if (policy.prohibitedClauses.includes(c)) {
      v.push({ code: `prohibited_${c}`, severity: "escalate", message: `${PROHIBITABLE_CLAUSES[c]} is prohibited by company policy.` });
    }
  }

  const total = contractValue(terms);
  if (total != null && total > policy.maxContractValue) {
    v.push({ code: "contract_value", severity: "escalate", message: `Contract value $${Math.round(total).toLocaleString("en-US")} exceeds the $${policy.maxContractValue.toLocaleString("en-US")} limit.` });
  }
  return v;
}

export interface AuthorizeInput {
  action: ActionKind;
  actor: Actor;
  policy: OrgPolicy;
  terms?: CommercialTerms;
  limits?: NegotiationLimits;
  supplier?: SupplierContext;
  channel?: string;
  /** An approval record already granted for exactly this action. */
  approvalGranted?: boolean;
}

export function authorize(input: AuthorizeInput): Decision {
  const { action, actor, policy, terms, limits, supplier, channel, approvalGranted } = input;
  const reasons: string[] = [];
  const violations: Violation[] = [];
  let requiresApproval = false;
  let allowed = true;
  const deny = (code: string, message: string) => {
    violations.push({ code, message, severity: "block" });
    allowed = false;
  };

  if (actor.type === "agent") {
    if (policy.emergencyStop && action !== "research") {
      deny("emergency_stop", "Emergency stop is active. All AI actions except research are halted.");
    }
    const needed = REQUIRED_LEVEL[action];
    if (needed === null) {
      // Commitments and policy changes are human-only. The agent may only request them.
      if (action === "modify_policy") deny("agent_policy_change", "AI agents cannot modify organization policy.");
      else {
        requiresApproval = true;
        reasons.push("Financial commitments require an authorized human (authority level 4).");
      }
    } else if (policy.aiAuthorityLevel < needed) {
      if (action === "send_message" || action === "counteroffer") {
        requiresApproval = true;
        reasons.push(`AI authority is level ${policy.aiAuthorityLevel}; level ${needed} is needed to act alone, so a human must approve.`);
      } else {
        deny("authority_level", `AI authority level ${policy.aiAuthorityLevel} does not permit ${action.replace("_", " ")}.`);
      }
    }
    if ((action === "send_message" || action === "counteroffer") && limits) {
      if (limits.mode === "copilot") {
        requiresApproval = true;
        reasons.push("Copilot mode: the AI recommends and a person sends.");
      } else if (limits.mode === "assisted") {
        requiresApproval = true;
        reasons.push("Assisted mode: each message needs individual approval.");
      } else if (!limits.modeAuthorized) {
        requiresApproval = true;
        reasons.push("Delegated mode has not been signed off by an authorized user.");
      }
      if (limits.mode === "delegated" && limits.roundsUsed >= Math.min(limits.maxRounds, policy.delegatedMaxRounds)) {
        requiresApproval = true;
        reasons.push("Delegated round limit reached; further rounds need a human.");
      }
    }
  } else {
    const perm = USER_PERMISSION[action];
    if (!actor.permissions?.includes(perm)) {
      deny("missing_permission", `Your role does not include the "${perm}" permission.`);
    }
  }

  if (channel && !policy.allowedChannels.includes(channel)) {
    deny("channel", `Channel "${channel}" is not an authorized communication channel.`);
  }

  if (terms && (action === "counteroffer" || action === "accept_offer" || action === "execute_contract" || action === "issue_purchase_order")) {
    const termViolations = evaluateTerms(policy, terms, limits);
    for (const tv of termViolations) {
      violations.push(tv);
      if (tv.severity === "block") allowed = false;
      else if (action !== "counteroffer") requiresApproval = true;
    }
    // A counteroffer that itself proposes prohibited terms is never sent.
    if (action === "counteroffer" && termViolations.some((t) => t.severity === "escalate")) {
      allowed = false;
    }
  }

  if (supplier && (action === "accept_offer" || action === "execute_contract" || action === "issue_purchase_order")) {
    if (policy.approvedSuppliersOnly && !["approved", "preferred"].includes(supplier.status)) {
      violations.push({ code: "supplier_not_approved", severity: "escalate", message: "Supplier is not on the approved supplier list." });
      requiresApproval = true;
    }
    const missing = policy.requiredCertifications.filter((c) => !supplier.certifications.includes(c));
    if (missing.length) {
      violations.push({ code: "missing_certifications", severity: "escalate", message: `Supplier lacks required certifications: ${missing.join(", ")}.` });
      requiresApproval = true;
    }
    if (supplier.paymentHold) {
      deny("payment_hold", "Supplier payment details changed recently and are on hold pending verification.");
    }
  }

  if (action === "accept_offer" || action === "execute_contract" || action === "issue_purchase_order") {
    const value = terms ? contractValue(terms) : null;
    if (actor.type === "user" && value != null && (actor.approvalLimit ?? 0) < value) {
      requiresApproval = true;
      reasons.push(`Value $${Math.round(value).toLocaleString("en-US")} exceeds your approval limit; a higher approver must sign off.`);
    }
    if (value != null && value > policy.approvalThreshold) {
      reasons.push(`Above the $${policy.approvalThreshold.toLocaleString("en-US")} approval threshold.`);
      if (actor.type === "agent") requiresApproval = true;
    }
    if (action === "execute_contract" && actor.type === "agent") {
      deny("agent_contract_execution", "AI agents cannot sign or execute contracts.");
    }
  }

  if (approvalGranted && allowed) requiresApproval = false;

  return {
    action,
    allowed,
    requiresApproval: allowed && requiresApproval,
    requiredPermission: requiresApproval ? USER_PERMISSION[action === "counteroffer" ? "send_message" : action] : null,
    violations,
    reasons,
  };
}
