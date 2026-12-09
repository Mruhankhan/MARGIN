import { z } from "zod";
import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { DEFAULT_WEIGHTS } from "@/server/domain/scoring";
import { assertCan, ValidationError, type Ctx } from "./context";
import { recordAudit } from "./audit";
import { getAccount } from "./identity";

export const INDUSTRIES = {
  manufacturing: "Manufacturing",
  food_production: "Food and beverage production",
  construction: "Construction",
  healthcare: "Healthcare",
  retail: "Retail and distribution",
  logistics: "Logistics",
  energy: "Energy and utilities",
  technology: "Technology",
  public_sector: "Public sector",
  other: "Other",
} as const;

export const COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-1000", "1001-5000", "5000+"] as const;

const money = z.coerce.number().min(0).max(1_000_000_000_000);

const OrganizationFields = z.object({
  name: z.string().trim().min(2, "Enter your company name").max(120),
  industry: z.enum(Object.keys(INDUSTRIES) as [keyof typeof INDUSTRIES, ...(keyof typeof INDUSTRIES)[]]),
  companySize: z.enum(COMPANY_SIZES).optional().or(z.literal("")).transform((v) => v || null),
  country: z.string().trim().max(80).optional().transform((v) => v || null),
  website: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => v || null)
    .refine((v) => v == null || /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(v), "Enter the full website address, starting with https://"),
  title: z.string().trim().max(80).optional().transform((v) => v || null),
  /** The creator's own approval limit. Later changes need another administrator. */
  approvalLimit: money.default(0),
  approvalThreshold: money.default(5000),
  maxTotalPurchase: money.default(100000),
  maxContractValue: money.default(250000),
});
export const OrganizationInput = OrganizationFields
  .refine((v) => v.maxTotalPurchase >= 1 && v.maxContractValue >= 1, { message: "The largest purchase and contract value must be at least $1.", path: ["maxTotalPurchase"] })
  .refine((v) => v.approvalThreshold <= v.maxTotalPurchase, { message: "The approval threshold can't be higher than the largest allowed purchase, or nothing would ever need approval.", path: ["approvalThreshold"] });

/**
 * Creates an organization with the signed-in account as its first administrator.
 * Joining an existing organization is only possible by invitation; creating one never
 * grants anything in another organization.
 */
export async function createOrganization(accountId: string, input: unknown): Promise<{ orgId: string; userId: string }> {
  const parsed = OrganizationInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const v = parsed.data;
  const account = await getAccount(accountId);
  if (!account) throw new ValidationError("Your sign-in has expired. Sign in again.");
  const owned = (await db().get<{ c: number }>("SELECT COUNT(*) c FROM organizations WHERE created_by_account = ? AND created_at > ?", [accountId, new Date(Date.now() - 86_400_000).toISOString()]))!.c;
  if (owned >= 3) throw new ValidationError("You have created several organizations today. Try again tomorrow, or contact support.");
  const orgId = newId("org");
  const userId = newId("usr");
  const now = new Date().toISOString();
  await db().tx(async () => {
    await db().run(
      "INSERT INTO organizations (id, name, industry, company_size, country, website, created_by_account, created_at) VALUES (?,?,?,?,?,?,?,?)",
      [orgId, v.name, v.industry, v.companySize, v.country, v.website, accountId, now],
    );
    await db().run(
      "INSERT INTO users (id, org_id, account_id, email, name, title, role, approval_limit, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [userId, orgId, accountId, account.email, account.name, v.title, "admin", v.approvalLimit, "active", now],
    );
    await db().run(
      `INSERT INTO organization_policies (org_id, ai_authority_level, max_unit_price, max_total_purchase, max_contract_value, max_contract_months, permitted_payment_terms,
         approved_suppliers_only, required_certifications, prohibited_clauses, approval_threshold, allowed_channels, delegated_max_rounds, scoring_weights, version, updated_at, updated_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        orgId, 1, null, v.maxTotalPurchase, v.maxContractValue, 12, json.str(["Net 30", "Net 45", "Net 60"]), 0, json.str([]),
        json.str(["exclusivity", "auto_renewal", "unlimited_liability", "advance_payment"]), v.approvalThreshold, json.str(["email"]), 3, json.str(DEFAULT_WEIGHTS), 1, now, userId,
      ],
    );
  });
  const ctx = { orgId, userId, name: account.name } as Ctx;
  await recordAudit({ orgId, actor: { type: "user", ctx }, action: "organization.created", entityType: "organization", entityId: orgId, authorization: "self-service sign-up (verified Google account)", result: "success", detail: { name: v.name } });
  return { orgId, userId };
}

export async function getOrganization(ctx: Ctx) {
  return (await db().get<{ id: string; name: string; industry: string; company_size: string | null; country: string | null; website: string | null; onboarding_completed_at: string | null; created_at: string }>(
    "SELECT id, name, industry, company_size, country, website, onboarding_completed_at, created_at FROM organizations WHERE id = ?",
    [ctx.orgId],
  ))!;
}

const ProfileInput = OrganizationFields.pick({ name: true, industry: true, companySize: true, country: true, website: true });

export async function updateOrganizationProfile(ctx: Ctx, input: unknown) {
  assertCan(ctx, "policies.manage");
  const parsed = ProfileInput.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0].message);
  const v = parsed.data;
  await db().run("UPDATE organizations SET name = ?, industry = ?, company_size = ?, country = ?, website = ? WHERE id = ?", [v.name, v.industry, v.companySize, v.country, v.website, ctx.orgId]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "organization.profile_updated", entityType: "organization", entityId: ctx.orgId, authorization: "permission:policies.manage", result: "success" });
}

export async function completeOnboarding(ctx: Ctx) {
  assertCan(ctx, "policies.manage");
  await db().run("UPDATE organizations SET onboarding_completed_at = COALESCE(onboarding_completed_at, ?) WHERE id = ?", [new Date().toISOString(), ctx.orgId]);
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "organization.onboarding_completed", entityType: "organization", entityId: ctx.orgId, authorization: "permission:policies.manage", result: "success" });
}

/** Progress of the getting-started checklist, computed from real data. */
export async function setupProgress(ctx: Ctx) {
  const o = ctx.orgId;
  const count = async (sql: string) => (await db().get<{ c: number }>(sql, [o]))!.c;
  const [policy, members, invites, suppliers, requests, mailboxes] = await Promise.all([
    db().get<{ version: number }>("SELECT version FROM organization_policies WHERE org_id = ?", [o]),
    count("SELECT COUNT(*) c FROM users WHERE org_id = ? AND status = 'active'"),
    count("SELECT COUNT(*) c FROM invitations WHERE org_id = ? AND accepted_at IS NULL AND revoked_at IS NULL"),
    count("SELECT COUNT(*) c FROM suppliers WHERE org_id = ? AND archived_at IS NULL"),
    count("SELECT COUNT(*) c FROM purchase_requests WHERE org_id = ?"),
    count("SELECT COUNT(*) c FROM mail_connections WHERE org_id = ? AND status = 'connected'"),
  ]);
  return {
    policiesReviewed: (policy?.version ?? 1) > 1,
    teamInvited: members > 1 || invites > 0,
    supplierAdded: suppliers > 0,
    requestCreated: requests > 0,
    mailboxConnected: mailboxes > 0,
  };
}
