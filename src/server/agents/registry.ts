/** The specialized agents. Each has a narrow responsibility and a maximum authority level. */
export const AGENTS = {
  orchestrator: { name: "Procurement Orchestrator", role: "Turns requests into workflows, assigns tasks, enforces workflow transitions.", maxLevel: 1 },
  research: { name: "Supplier Research Agent", role: "Discovers and profiles suppliers from your records and configured sources.", maxLevel: 1 },
  sourcing: { name: "Sourcing Agent", role: "Drafts RFQs and tracks supplier invitations and responses.", maxLevel: 2 },
  proposal: { name: "Proposal Analysis Agent", role: "Extracts quotation terms and computes comparable landed cost.", maxLevel: 1 },
  negotiation: { name: "Negotiation Agent", role: "Builds strategy and drafts counteroffers inside signed-off limits.", maxLevel: 3 },
  contract: { name: "Contract Intelligence Agent", role: "Segments clauses, flags risk and tracks renewal windows.", maxLevel: 1 },
  relationship: { name: "Supplier Relationship Agent", role: "Maintains supplier history and detects performance patterns.", maxLevel: 1 },
  opportunity: { name: "Opportunity Detection Agent", role: "Finds savings and inefficiencies from purchasing data.", maxLevel: 1 },
  compliance: { name: "Compliance & Policy Agent", role: "Checks every proposed action against policy and routes approvals. Deterministic, not an LLM.", maxLevel: 1 },
} as const;
export type AgentKey = keyof typeof AGENTS;
