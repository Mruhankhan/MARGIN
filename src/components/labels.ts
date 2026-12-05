/** Human-readable labels for audit actions. Unknown actions fall back to a readable form of the key. */
const ACTIONS: Record<string, string> = {
  "auth.signed_in": "Signed in",
  "auth.switched_demo_user": "Switched demo user",
  "supplier.created": "Supplier added",
  "supplier.status_changed": "Supplier status changed",
  "supplier.risk_changed": "Supplier risk reclassified",
  "supplier.payment_details_changed": "Supplier payment details changed; payment hold applied",
  "supplier.payment_details_recorded": "Supplier payment details recorded",
  "supplier.payment_details_verified": "Supplier payment details verified",
  "supplier.certification_verified": "Certification verified",
  "request.created": "Purchase request submitted",
  "request.duplicate_detected": "Possible duplicate request stopped for confirmation",
  "request.status_changed": "Purchase request status changed",
  "sourcing.event_created": "Sourcing event created",
  "sourcing.rfq_drafted": "RFQ drafted",
  "sourcing.rfq_sent": "RFQ sent to suppliers",
  "sourcing.quotation_recorded": "Supplier proposal recorded",
  "sourcing.status_changed": "Sourcing event status changed",
  "sourcing.award_requested": "Award sent for approval",
  "negotiation.created": "Negotiation created",
  "negotiation.mode_authorized": "Negotiation mode authorized",
  "negotiation.started": "Negotiation started",
  "negotiation.counter_prepared": "Counteroffer prepared",
  "negotiation.counter_blocked": "Counteroffer blocked by policy",
  "negotiation.supplier_response_recorded": "Supplier response recorded",
  "negotiation.escalated": "Negotiation escalated to a person",
  "negotiation.escalation_resolved": "Escalation resolved",
  "negotiation.acceptance_requested": "Acceptance sent for approval",
  "negotiation.acceptance_blocked": "Acceptance blocked by policy",
  "negotiation.cancelled": "Negotiation cancelled",
  "message.sent": "Message sent to supplier",
  "approval.approved": "Approval granted",
  "approval.rejected": "Approval rejected",
  "approval.decided": "Approval decided",
  "contract.uploaded": "Contract uploaded and analyzed",
  "contract.clause_reviewed": "Contract clause reviewed",
  "contract.execution_requested": "Contract execution requested",
  "opportunities.detected": "Opportunity analysis run",
  "opportunity.status_changed": "Opportunity status changed",
  "opportunity.savings_verified": "Realized savings verified",
  "policy.updated": "Policy updated",
  "emergency_stop.activated": "Emergency stop activated",
  "emergency_stop.released": "Emergency stop released",
  "agent.run": "AI command run",
  "agent.command": "AI command run",
  "purchase_order.created": "Purchase order created",
  "purchase_order.duplicate_blocked": "Duplicate purchase order blocked",
  "negotiation.counter_proposed": "Counteroffer proposed",
};

export function actionLabel(action: string): string {
  if (ACTIONS[action]) return ACTIONS[action];
  const [, verb = action] = action.split(".");
  const s = verb.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Opportunity kinds produced by domain/opportunities.ts. */
export const KIND_LABEL: Record<string, string> = {
  price_variance: "Price variance",
  price_increase: "Price increase",
  consolidation: "Order consolidation",
  alternative_supplier: "Alternative supplier",
  renewal: "Renewal leverage",
  performance: "Performance risk",
};
