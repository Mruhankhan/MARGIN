import type { ExtractedQuote } from "@/server/domain/quotes";

export const INTENTS = [
  "find_suppliers",
  "find_reliable_suppliers",
  "compare_proposals",
  "negotiate",
  "review_expiring_contracts",
  "identify_opportunities",
  "unknown",
] as const;
export type Intent = (typeof INTENTS)[number];

export interface IntentResult {
  intent: Intent;
  category: string | null;
  supplierName: string | null;
  quantity: number | null;
  days: number | null;
  /** One-line restatement shown to the user. */
  interpretation: string;
}

export interface DraftInput {
  supplierName: string;
  item: string;
  price: number;
  quantity: number;
  period: string;
  paymentTerms: string;
  contractMonths: number;
  rejectTerms: string[];
  evidence: string[];
  tone: "opening" | "counter" | "final";
}

/**
 * Language tasks only. Providers never decide prices, permissions or approvals:
 * those come from the deterministic domain layer and the policy engine.
 */
export interface LlmProvider {
  name: "anthropic" | "deterministic";
  classifyIntent(command: string): Promise<IntentResult>;
  extractQuote(untrustedText: string): Promise<Omit<ExtractedQuote, "flags">>;
  draftMessage(input: DraftInput): Promise<string>;
}
