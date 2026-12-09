import { z } from "zod";
import { db, json } from "@/server/db/client";
import type { AuthorityLevel, ClauseKey, OrgPolicy } from "@/server/domain/policy";
import { PROHIBITABLE_CLAUSES } from "@/server/domain/policy";
import { DEFAULT_WEIGHTS, type ScoringFactor } from "@/server/domain/scoring";
import { assertCan, type Ctx, ValidationError } from "./context";
import { recordAudit } from "./audit";
import { notify } from "./notifications";

interface PolicyRow {
  ai_authority_level: number;
  max_unit_price: number | null;
  max_total_purchase: number;
  max_contract_value: number;
  max_contract_months: number;
  permitted_payment_terms: string;
  approved_suppliers_only: number;
  required_certifications: string;
  prohibited_clauses: string;
  approval_threshold: number;
  allowed_channels: string;
  delegated_max_rounds: number;
  scoring_weights: string;
  version: number;
  updated_at: string;
  updated_by: string | null;
}

export interface PolicyView extends OrgPolicy {
  version: number;
  updatedAt: string;
  updatedBy: string | null;
  scoringWeights: Record<ScoringFactor, number>;
}

/** Policy is always read from the database, never from model output or supplier content. */
export async function getPolicy(orgId: string): Promise<PolicyView> {
  const row = await db().get<PolicyRow & { emergency_stop: number; updated_by_name: string | null }>(
    `SELECT p.*, o.emergency_stop, u.name AS updated_by_name FROM organization_policies p
     JOIN organizations o ON o.id = p.org_id LEFT JOIN users u ON u.id = p.updated_by WHERE p.org_id = ?`,
    [orgId],
  );
  if (!row) throw new Error("Organization policy missing");
  return {
    aiAuthorityLevel: row.ai_authority_level as AuthorityLevel,
    maxUnitPrice: row.max_unit_price,
    maxTotalPurchase: row.max_total_purchase,
    maxContractValue: row.max_contract_value,
    maxContractMonths: row.max_contract_months,
    permittedPaymentTerms: json.parse<string[]>(row.permitted_payment_terms, []),
    approvedSuppliersOnly: Boolean(row.approved_suppliers_only),
    requiredCertifications: json.parse<string[]>(row.required_certifications, []),
    prohibitedClauses: json.parse<ClauseKey[]>(row.prohibited_clauses, []),
    approvalThreshold: row.approval_threshold,
    allowedChannels: json.parse<string[]>(row.allowed_channels, []),
    delegatedMaxRounds: row.delegated_max_rounds,
    emergencyStop: Boolean(row.emergency_stop),
    version: row.version,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by_name,
    scoringWeights: { ...DEFAULT_WEIGHTS, ...json.parse<Record<ScoringFactor, number>>(row.scoring_weights, DEFAULT_WEIGHTS) },
  };
}

export const PolicyInput = z.object({
  aiAuthorityLevel: z.coerce.number().int().min(1).max(3),
  maxUnitPrice: z.union([z.literal(""), z.coerce.number().positive()]).transform((v) => (v === "" ? null : v)),
  maxTotalPurchase: z.coerce.number().positive(),
  maxContractValue: z.coerce.number().positive(),
  maxContractMonths: z.coerce.number().int().min(1).max(120),
  permittedPaymentTerms: z.array(z.string().regex(/^Net \d{1,3}$/)).min(1),
  approvedSuppliersOnly: z.boolean(),
  requiredCertifications: z.array(z.string().min(2).max(40)),
  prohibitedClauses: z.array(z.enum(Object.keys(PROHIBITABLE_CLAUSES) as [ClauseKey, ...ClauseKey[]])),
  approvalThreshold: z.coerce.number().min(0),
  allowedChannels: z.array(z.enum(["email", "portal"])).min(1),
  delegatedMaxRounds: z.coerce.number().int().min(1).max(10),
  scoringWeights: z.record(z.string(), z.coerce.number().min(0).max(100)),
}).refine((v) => v.approvalThreshold <= v.maxTotalPurchase, { message: "The approval threshold can't be higher than the largest allowed purchase, or nothing would ever need approval.", path: ["approvalThreshold"] });
export type PolicyInputT = z.infer<typeof PolicyInput>;

/** Only humans with policies.manage can change policy. Agents have no code path here. */
export async function updatePolicy(ctx: Ctx, input: unknown): Promise<PolicyView> {
  assertCan(ctx, "policies.manage");
  const parsed = PolicyInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const p = parsed.data;
  const before = await getPolicy(ctx.orgId);
  await db().run(
    `UPDATE organization_policies SET ai_authority_level=?, max_unit_price=?, max_total_purchase=?, max_contract_value=?, max_contract_months=?,
       permitted_payment_terms=?, approved_suppliers_only=?, required_certifications=?, prohibited_clauses=?, approval_threshold=?, allowed_channels=?,
       delegated_max_rounds=?, scoring_weights=?, version = version + 1, updated_at=?, updated_by=? WHERE org_id=?`,
    [
      p.aiAuthorityLevel, p.maxUnitPrice, p.maxTotalPurchase, p.maxContractValue, p.maxContractMonths, json.str(p.permittedPaymentTerms),
      p.approvedSuppliersOnly ? 1 : 0, json.str(p.requiredCertifications), json.str(p.prohibitedClauses), p.approvalThreshold, json.str(p.allowedChannels),
      p.delegatedMaxRounds, json.str(p.scoringWeights), new Date().toISOString(), ctx.userId, ctx.orgId,
    ],
  );
  const changed = (Object.keys(p) as (keyof PolicyInputT)[]).filter((k) => JSON.stringify((before as unknown as Record<string, unknown>)[k]) !== JSON.stringify(p[k]));
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "policy.updated", entityType: "policy", entityId: ctx.orgId, authorization: "permission:policies.manage", result: "success", detail: { changed } });
  return getPolicy(ctx.orgId);
}

export async function setEmergencyStop(ctx: Ctx, on: boolean) {
  assertCan(ctx, "policies.manage");
  await db().run("UPDATE organizations SET emergency_stop = ?, emergency_stop_by = ?, emergency_stop_at = ? WHERE id = ?", [on ? 1 : 0, ctx.userId, new Date().toISOString(), ctx.orgId]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: on ? "emergency_stop.activated" : "emergency_stop.released", entityType: "organization", entityId: ctx.orgId, authorization: "permission:policies.manage", result: "success" });
  await notify(ctx.orgId, { severity: on ? "critical" : "info", title: on ? "Emergency stop activated" : "Emergency stop released", body: `${ctx.name} ${on ? "halted all AI actions except research" : "resumed AI actions within policy"}.`, link: "/app/policies" });
}
