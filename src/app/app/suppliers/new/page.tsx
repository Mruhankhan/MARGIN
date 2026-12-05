import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/services/context";
import { supplierFilterOptions } from "@/server/services/suppliers";
import { PageHeader, Panel, Notice } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { createSupplierAction, importRegistryCompanyAction } from "../../actions/suppliers";
import { DiscoveryUnavailableError, openCorporatesConfigured, searchCompanies, type RegistryCompany } from "@/server/integrations/discovery/opencorporates";
import { rateLimit, RateLimitError } from "@/server/security/rate-limit";

export const metadata = { title: "Add supplier" };

export default async function NewSupplierPage({ searchParams }: { searchParams: Promise<{ registry?: string }> }) {
  const ctx = await requireCtx();
  const query = ((await searchParams).registry ?? "").trim().slice(0, 120);
  const crumbs = [{ href: "/app/suppliers", label: "Suppliers" }];
  if (!can(ctx, "suppliers.manage")) {
    return (
      <>
        <PageHeader title="Add supplier" crumbs={crumbs} />
        <Notice tone="warn" title="Your role can't add suppliers">
          Ask an administrator or procurement manager to add the supplier, or to grant you suppliers.manage.
        </Notice>
      </>
    );
  }
  const opts = await supplierFilterOptions(ctx);
  const registry = openCorporatesConfigured();
  let results: RegistryCompany[] = [];
  let registryError: string | null = null;
  if (registry && query.length >= 2) {
    try {
      await rateLimit(`registry:${ctx.orgId}`, 30, 300);
      results = await searchCompanies(query);
    } catch (err) {
      if (err instanceof DiscoveryUnavailableError || err instanceof RateLimitError) registryError = err.message;
      else throw err;
    }
  }
  return (
    <>
      <PageHeader title="Add supplier" sub="Everything entered here is recorded as supplier-provided until someone on your team verifies it." crumbs={crumbs} />
      {registry ? (
        <div className="mb-4">
          <Panel title="Look up a registered company" note="From OpenCorporates. A registry record confirms the company exists; it says nothing about what it makes, its prices or its quality.">
            <form method="get" className="row" style={{ gap: 8 }}>
              <input className="input" name="registry" defaultValue={query} placeholder="Company name" aria-label="Company name" minLength={2} maxLength={120} />
              <button type="submit" className="btn">
                Search
              </button>
            </form>
            {registryError ? <div className="notice mt-3" data-tone="bad">{registryError}</div> : null}
            {query.length >= 2 && !registryError ? (
              results.length ? (
                <ul className="list-plain list-rows mt-3">
                  {results.map((c) => (
                    <li key={`${c.jurisdiction}/${c.companyNumber}`} className="row-between" style={{ gap: 12, alignItems: "flex-start" }}>
                      <div style={{ minWidth: 0 }}>
                        <div className="strong">{c.name}</div>
                        <div className="xs muted">
                          {c.jurisdiction.toUpperCase()} {c.companyNumber}
                          {c.status ? `, ${c.status}` : ""}
                          {c.incorporated ? `, incorporated ${c.incorporated}` : ""}
                        </div>
                        {c.address ? <div className="xs ink2">{c.address}</div> : null}
                      </div>
                      <ActionForm action={importRegistryCompanyAction} inline>
                        <input type="hidden" name="jurisdiction" value={c.jurisdiction} />
                        <input type="hidden" name="companyNumber" value={c.companyNumber} />
                        <input type="hidden" name="query" value={query} />
                        <Submit size="sm" variant="default">Add as prospect</Submit>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="small muted mt-3">No registered companies matched. Add the supplier by hand below.</p>
              )
            ) : null}
          </Panel>
        </div>
      ) : null}
      <Panel>
        <ActionForm action={createSupplierAction}>
          <fieldset className="fieldset">
            <legend>Company</legend>
            <div className="form-grid">
              <label className="field">
                <span className="field-label">Company name</span>
                <input className="input" name="name" required minLength={2} maxLength={120} />
              </label>
              <label className="field">
                <span className="field-label">Website</span>
                <input className="input" name="website" placeholder="example.com" />
              </label>
              <label className="field span-2">
                <span className="field-label">What they supply</span>
                <textarea className="textarea" name="description" style={{ minHeight: 64 }} />
              </label>
              <label className="field">
                <span className="field-label">City</span>
                <input className="input" name="city" />
              </label>
              <label className="field">
                <span className="field-label">Country</span>
                <input className="input" name="country" />
              </label>
              <label className="field">
                <span className="field-label">Region</span>
                <select className="select" name="region" defaultValue="">
                  <option value="">Not set</option>
                  {["North America", "Europe", "Asia Pacific", "Latin America", "Middle East & Africa"].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Status</span>
                <select className="select" name="status" defaultValue="prospect">
                  <option value="prospect">Prospect</option>
                  <option value="qualified">Qualified</option>
                  <option value="approved">Approved</option>
                </select>
                <span className="field-hint">If policy limits buying to approved suppliers, prospects can be researched but not awarded.</span>
              </label>
            </div>
          </fieldset>
          <fieldset className="fieldset">
            <legend>Capabilities</legend>
            <div className="field">
              <span className="field-label">Categories</span>
              <div className="row wrap" style={{ gap: 16 }}>
                {opts.categories.map((c) => (
                  <label key={c} className="checkline">
                    <input type="checkbox" name="categories" value={c} />
                    {c}
                  </label>
                ))}
              </div>
            </div>
            <div className="form-grid mt-4">
              <label className="field span-2">
                <span className="field-label">Other categories</span>
                <input className="input" name="otherCategories" placeholder="Comma separated" />
              </label>
              <label className="field">
                <span className="field-label">Minimum order quantity</span>
                <input className="input" name="minOrderQty" type="number" min="0" />
              </label>
              <label className="field">
                <span className="field-label">Typical lead time (days)</span>
                <input className="input" name="leadTimeDays" type="number" min="0" max="365" />
              </label>
            </div>
          </fieldset>
          <fieldset className="fieldset">
            <legend>Primary contact</legend>
            <div className="form-grid">
              <label className="field">
                <span className="field-label">Name</span>
                <input className="input" name="contactName" />
              </label>
              <label className="field">
                <span className="field-label">Email</span>
                <input className="input" name="contactEmail" type="email" />
                <span className="field-hint">Unverified until confirmed. Messages from unverified addresses are flagged.</span>
              </label>
            </div>
          </fieldset>
          <div className="form-actions">
            <Link href="/app/suppliers" className="btn">
              Cancel
            </Link>
            <Submit pendingText="Saving…">Add supplier</Submit>
          </div>
        </ActionForm>
      </Panel>
    </>
  );
}
