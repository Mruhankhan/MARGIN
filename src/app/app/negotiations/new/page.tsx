import "@/styles/screens/sourcing.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/services/context";
import { listSuppliers } from "@/server/services/suppliers";
import { listRequests } from "@/server/services/procurement";
import { getPolicy } from "@/server/services/policies";
import { db } from "@/server/db/client";
import { PageHeader, Panel, Notice } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { createNegotiationAction } from "../../actions/negotiations";

export const metadata = { title: "New negotiation" };

const CONCESSIONS = ["Longer contract (up to policy maximum)", "Higher volume commitment", "Faster payment within permitted terms", "Flexible delivery windows", "Forecast sharing"];

export default async function NewNegotiationPage({ searchParams }: { searchParams: Promise<{ supplier?: string; request?: string }> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const crumbs = [{ href: "/app/negotiations", label: "Negotiations" }];
  if (!can(ctx, "negotiations.manage")) {
    return (
      <>
        <PageHeader title="New negotiation" crumbs={crumbs} />
        <Notice tone="warn" title="Your role can't start negotiations">
          Ask a procurement manager to set one up, or to grant you negotiations.manage.
        </Notice>
      </>
    );
  }
  const suppliers = (await listSuppliers(ctx)).filter((s) => s.status !== "suspended");
  const requests = (await listRequests(ctx)).filter((r) => !["closed", "cancelled", "awarded"].includes(r.status));
  const policy = await getPolicy(ctx.orgId);
  const canDelegate = can(ctx, "negotiations.delegate");
  const req = sp.request ? requests.find((r) => r.id === sp.request) : undefined;
  const lastPrice =
    sp.supplier && req
      ? (await db().get<{ unit_price: number }>("SELECT unit_price FROM purchase_orders WHERE org_id = ? AND status <> 'cancelled' AND supplier_id = ? ORDER BY ordered_on DESC LIMIT 1", [ctx.orgId, sp.supplier]))?.unit_price
      : undefined;

  return (
    <>
      <PageHeader
        title="New negotiation"
        crumbs={crumbs}
        sub="You set the limits. Margin never chooses its own target or maximum, and it cannot exceed what you enter here."
      />
      <Panel className="src-form">
        <ActionForm action={createNegotiationAction}>
          <fieldset className="fieldset">
            <legend>Who and what</legend>
            <div className="form-grid">
              <label className="field">
                <span className="field-label">Supplier</span>
                <select className="select" name="supplierId" required defaultValue={sp.supplier ?? ""}>
                  <option value="" disabled>
                    Choose a supplier
                  </option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Purchase request (optional)</span>
                <select className="select" name="requestId" defaultValue={req?.id ?? ""}>
                  <option value="">None</option>
                  {requests.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.reference}: {r.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field span-2">
                <span className="field-label">Objective</span>
                <input className="input" name="objective" required minLength={10} defaultValue={req ? `Reduce unit price for ${req.title.toLowerCase()} without changing specifications` : ""} placeholder="Reduce unit price for aluminum enclosures without changing specifications" />
              </label>
            </div>
          </fieldset>
          <fieldset className="fieldset">
            <legend>Price corridor</legend>
            <div className="form-grid">
              <label className="field">
                <span className="field-label">Current price you pay (baseline)</span>
                <input className="input" name="baselinePrice" type="number" step="0.01" min="0" defaultValue={lastPrice} />
                <span className="field-hint">Savings are measured against this. Leave blank for a new item.</span>
              </label>
              <label className="field">
                <span className="field-label">Supplier&apos;s current offer</span>
                <input className="input" name="initialOffer" type="number" step="0.01" min="0" required />
              </label>
              <label className="field">
                <span className="field-label">Target price</span>
                <input className="input" name="targetPrice" type="number" step="0.01" min="0.01" required />
              </label>
              <label className="field">
                <span className="field-label">Maximum authorized price</span>
                <input className="input" name="maxPrice" type="number" step="0.01" min="0" required />
                <span className="field-hint">A hard limit. No message or acceptance above it can be sent.{policy.maxUnitPrice ? ` Policy ceiling $${policy.maxUnitPrice}.` : ""}</span>
              </label>
              <label className="field">
                <span className="field-label">Quantity</span>
                <input className="input" name="quantity" type="number" min="1" required defaultValue={req?.quantity} />
              </label>
              <label className="field">
                <span className="field-label">Per</span>
                <select className="select" name="quantityPeriod" defaultValue={req && req.recurrence !== "one_time" ? req.recurrence : "month"}>
                  <option value="week">Week</option>
                  <option value="month">Month</option>
                  <option value="quarter">Quarter</option>
                  <option value="year">Year</option>
                </select>
              </label>
            </div>
          </fieldset>
          <fieldset className="fieldset">
            <legend>Terms and limits</legend>
            <div className="form-grid">
              <label className="field">
                <span className="field-label">Required payment terms</span>
                <select className="select" name="requiredPaymentTerms" defaultValue={policy.permittedPaymentTerms[0]}>
                  {policy.permittedPaymentTerms.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Maximum contract length (months)</span>
                <input className="input" name="maxContractMonths" type="number" min="1" max={policy.maxContractMonths} defaultValue={Math.min(12, policy.maxContractMonths)} required />
                <span className="field-hint">Policy maximum: {policy.maxContractMonths} months.</span>
              </label>
              <label className="field">
                <span className="field-label">Maximum rounds</span>
                <input className="input" name="maxRounds" type="number" min="1" max="10" defaultValue={Math.min(5, policy.delegatedMaxRounds)} />
              </label>
              <label className="field">
                <span className="field-label">Mode</span>
                <select className="select" name="mode" defaultValue="copilot">
                  <option value="copilot">Copilot: Margin drafts, a person sends</option>
                  <option value="assisted">Assisted: Margin sends after each draft is approved</option>
                  <option value="delegated" disabled={!canDelegate}>
                    Delegated: Margin negotiates within these limits{canDelegate ? "" : " (needs delegation authority)"}
                  </option>
                </select>
              </label>
              <div className="field span-2">
                <span className="field-label">Concessions Margin may offer</span>
                <div className="src-concessions">
                  {CONCESSIONS.map((c) => (
                    <label key={c} className="checkline">
                      <input type="checkbox" name="concessions" value={c} />
                      {c}
                    </label>
                  ))}
                </div>
              </div>
              <label className="field span-2">
                <span className="field-label">Strategy notes</span>
                <textarea className="textarea" name="strategy" placeholder="Context the negotiator should know: alternatives, relationship history, what matters most" />
              </label>
            </div>
          </fieldset>
          <Notice tone="info">Prohibited by policy and never offered: {policy.prohibitedClauses.map((c) => c.replace(/_/g, " ")).join(", ") || "nothing configured"}. Accepting any price still needs a person with commitment authority.</Notice>
          <div className="form-actions">
            <Link href="/app/negotiations" className="btn">
              Cancel
            </Link>
            <Submit pendingText="Creating…">Create negotiation</Submit>
          </div>
        </ActionForm>
      </Panel>
    </>
  );
}
