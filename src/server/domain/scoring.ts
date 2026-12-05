/**
 * Configurable supplier evaluation model. Each factor is scored 0–100 from the
 * most trustworthy available fact. Missing factors are excluded (not guessed)
 * and reported through `coverage`, so a high score built on thin data is visible.
 */
import { round2 } from "@/shared/money";

export const SCORING_FACTORS = {
  price: "Price competitiveness",
  quality: "Product quality",
  delivery: "Delivery reliability",
  financial: "Financial stability",
  compliance: "Compliance",
  responsiveness: "Responsiveness",
  geographic: "Geographic risk",
} as const;
export type ScoringFactor = keyof typeof SCORING_FACTORS;

export const PROVENANCE = {
  verified: { label: "Verified", rank: 4, description: "Confirmed by Meridian records or your team against source documents." },
  third_party: { label: "Third-party data", rank: 3, description: "From an external data provider, with source recorded." },
  supplier_provided: { label: "Supplier-provided", rank: 2, description: "Stated by the supplier; not independently checked." },
  ai_estimate: { label: "AI estimate", rank: 1, description: "Inferred by an AI agent; treat as a lead, not a fact." },
} as const;
export type Provenance = keyof typeof PROVENANCE;

export const DEFAULT_WEIGHTS: Record<ScoringFactor, number> = {
  price: 25,
  quality: 20,
  delivery: 20,
  financial: 10,
  compliance: 10,
  responsiveness: 10,
  geographic: 5,
};

export interface Fact {
  factor: ScoringFactor;
  value: number;
  provenance: Provenance;
  source: string;
  recordedAt: string;
}

export interface FactorResult {
  factor: ScoringFactor;
  label: string;
  weight: number;
  value: number | null;
  provenance: Provenance | null;
  source: string | null;
  contribution: number | null;
}

export interface SupplierScore {
  total: number | null;
  coverage: number;
  factors: FactorResult[];
  lowConfidence: boolean;
}

export function bestFact(facts: Fact[], factor: ScoringFactor): Fact | null {
  const candidates = facts.filter((f) => f.factor === factor);
  if (!candidates.length) return null;
  return candidates.sort((a, b) => PROVENANCE[b.provenance].rank - PROVENANCE[a.provenance].rank || b.recordedAt.localeCompare(a.recordedAt))[0];
}

export function scoreSupplier(facts: Fact[], weights: Record<ScoringFactor, number> = DEFAULT_WEIGHTS): SupplierScore {
  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  let covered = 0;
  let weighted = 0;
  let aiWeight = 0;
  const factors: FactorResult[] = (Object.keys(SCORING_FACTORS) as ScoringFactor[]).map((factor) => {
    const w = weights[factor] ?? 0;
    const fact = bestFact(facts, factor);
    if (fact && w > 0) {
      covered += w;
      weighted += w * fact.value;
      if (fact.provenance === "ai_estimate") aiWeight += w;
    }
    return {
      factor,
      label: SCORING_FACTORS[factor],
      weight: w,
      value: fact?.value ?? null,
      provenance: fact?.provenance ?? null,
      source: fact?.source ?? null,
      contribution: fact && w > 0 ? round2((w * fact.value) / totalWeight) : null,
    };
  });
  const coverage = round2(covered / totalWeight);
  return {
    total: covered > 0 ? round2(weighted / covered) : null,
    coverage,
    factors,
    lowConfidence: coverage < 0.6 || aiWeight / Math.max(covered, 1) > 0.4,
  };
}
