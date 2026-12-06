import "@/styles/screens/governance.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/services/context";
import { supplierFilterOptions } from "@/server/services/suppliers";
import { db } from "@/server/db/client";
import { getPolicy } from "@/server/services/policies";
import { PageHeader, Panel, Notice } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { createRequestAction } from "../../actions/procurement";
import { DateInput } from "@/components/client/date-input";

export const metadata = { title: "New purchase request" };

const DEPARTMENTS = ["Assembly", "Facilities", "Fabrication", "Finance", "IT", "Logistics", "Maintenance", "Operations", "Quality"];

export default async function NewRequestPage() {
  const ctx = await requireCtx();
  if (!can(ctx, "requests.create")) {
    return (
      <>
        <PageHeader title="New purchase request" crumbs={[{ href: "/app/requests", label: "Purchase Requests" }]} />
        <Notice tone="warn" title="Your role can't create purchase requests">
          Ask an administrator to add the requests.create permission to your role.
        </Notice>
      </>
    );
  }
  const opts = await supplierFilterOptions(ctx);
  const depts = [...new Set([...DEPARTMENTS, ...(await db().all<{ d: string }>("SELECT DISTINCT department d FROM purchase_orders WHERE org_id = ?", [ctx.orgId])).map((r) => r.d)])].sort();
  const policy = await getPolicy(ctx.orgId);
  const certs = [...new Set([...opts.certifications, ...policy.requiredCertifications])].sort();
  return (
    <>
      <PageHeader title="New purchase request" sub="Describe the need in plain terms. Margin checks for duplicates and uses this to draft the RFQ." crumbs={[{ href: "/app/requests", label: "Purchase Requests" }]} />
      <Panel flush>
        <ActionForm action={createRequestAction} className="gov-flush-form">
          <div className="gov-sections">
            <fieldset className="gov-section" data-tour="request-need">
              <legend className="gov-section-title">What do you need?</legend>
              <div className="form-grid gov-section-fields">
                <label className="field span-2">
                  <span className="field-label">Title</span>
                  <input className="input" name="title" required minLength={4} maxLength={140} placeholder="Aluminum enclosures, 6061-T6, anodized" />
                </label>
                <label className="field">
                  <span className="field-label">Category</span>
                  <input className="input" name="category" required list="categories" placeholder="Machined metal parts" />
                  <datalist id="categories">
                    {opts.categories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </label>
                <label className="field">
                  <span className="field-label">Department</span>
                  <select className="select" name="department" required defaultValue="">
                    <option value="" disabled>
                      Choose a department
                    </option>
                    {depts.map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Quantity</span>
                  <input className="input" name="quantity" type="number" min="1" step="any" required inputMode="decimal" />
                </label>
                <div className="gov-pair">
                  <label className="field">
                    <span className="field-label">Unit</span>
                    <input className="input" name="unit" defaultValue="units" required />
                  </label>
                  <label className="field">
                    <span className="field-label">Frequency</span>
                    <select className="select" name="recurrence" defaultValue="one_time">
                      <option value="one_time">One time</option>
                      <option value="week">Every week</option>
                      <option value="month">Every month</option>
                      <option value="quarter">Every quarter</option>
                      <option value="year">Every year</option>
                    </select>
                  </label>
                </div>
                <label className="field span-2">
                  <span className="field-label">Specifications</span>
                  <textarea className="textarea" name="specifications" placeholder="Material, tolerances, finish, packaging, drawings referenced" />
                </label>
                <label className="field span-2">
                  <span className="field-label">Why it’s needed</span>
                  <textarea className="textarea gov-textarea-short" name="description" placeholder="Optional context for approvers" />
                </label>
              </div>
            </fieldset>
            <fieldset className="gov-section" data-tour="request-requirements">
              <legend className="gov-section-title">Requirements</legend>
              <div className="form-grid gov-section-fields">
                <label className="field">
                  <span className="field-label">Needed by</span>
                  <DateInput className="input" name="neededBy" />
                </label>
                <label className="field">
                  <span className="field-label">Delivery location</span>
                  <input className="input" name="deliveryLocation" placeholder="Plant 2, Dock B" />
                </label>
                <label className="field">
                  <span className="field-label">Estimated unit price (USD)</span>
                  <input className="input" name="estimatedUnitPrice" type="number" min="0" step="any" inputMode="decimal" />
                  <span className="field-hint">Your best estimate. With the quantity, it decides who has to approve the request. Never shared with suppliers.</span>
                </label>
                <label className="field">
                  <span className="field-label">Budget (total, USD)</span>
                  <input className="input" name="budgetTotal" type="number" min="0" step="any" inputMode="decimal" />
                  <span className="field-hint">Optional. If set, it is used for approval routing instead of the estimate, and proposals over it are flagged. Never shared with suppliers.</span>
                </label>
                <label className="field">
                  <span className="field-label">Maximum lead time (days)</span>
                  <input className="input" name="maxLeadTimeDays" type="number" min="1" step="1" />
                </label>
                <div className="field span-2">
                  <span className="field-label">Required certifications</span>
                  <div className="gov-choices">
                    {certs.map((c) => (
                      <label key={c} className="checkline">
                        <input type="checkbox" name="certifications" value={c} defaultChecked={policy.requiredCertifications.includes(c)} />
                        {c}
                      </label>
                    ))}
                  </div>
                  <span className="field-hint">Certifications required by company policy are pre-selected.</span>
                </div>
                <label className="checkline span-2">
                  <input type="checkbox" name="confirmDuplicate" />
                  If Margin finds a similar open request, create this one anyway
                </label>
              </div>
            </fieldset>
          </div>
          <div className="gov-form-actions">
            <Link href="/app/requests" className="btn">
              Cancel
            </Link>
            <Submit pendingText="Submitting…">Submit request</Submit>
          </div>
        </ActionForm>
      </Panel>
    </>
  );
}
