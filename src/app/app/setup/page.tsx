import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/services/context";
import { COMPANY_SIZES, INDUSTRIES, getOrganization, setupProgress } from "@/server/services/organizations";
import { PageHeader, Panel, Badge, Notice } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { completeSetupAction, updateOrganizationAction } from "../actions/people";

export const metadata = { title: "Getting started" };

export default async function SetupPage() {
  const ctx = await requireCtx();
  const [org, p] = await Promise.all([getOrganization(ctx), setupProgress(ctx)]);
  const admin = can(ctx, "policies.manage");
  // The order matters: limits and people first, so the first real request is routed correctly.
  const steps = [
    { done: p.policiesReviewed, title: "Review approval rules", body: "Set the approval threshold, spending ceilings, prohibited contract clauses and how much the AI may do on its own.", href: "/app/policies", cta: "Open Policies", show: admin },
    { done: p.teamInvited, title: "Invite your team", body: "Give each person a role and an approval limit. People sign in with Google using the address you invite.", href: "/app/people", cta: "Invite people", show: can(ctx, "members.manage") },
    { done: p.mailboxConnected, title: "Connect a mailbox for supplier email", body: "RFQs and negotiation messages are sent from it and supplier replies come back into Margin. Without one, nothing is emailed.", href: "/app/integrations", cta: "Connect email", show: can(ctx, "integrations.manage") },
    { done: p.supplierAdded, title: "Add your suppliers", body: "Add the companies you buy from, with a contact email for each, or look them up in the company registry if it's configured.", href: "/app/suppliers/new", cta: "Add a supplier", show: can(ctx, "suppliers.manage") },
    { done: p.requestCreated, title: "Create your first purchase request", body: "Describe what you need, the quantity and an estimated price. Margin routes it for approval by your rules.", href: "/app/requests/new", cta: "New request", show: can(ctx, "requests.create") },
  ].filter((s) => s.show);
  const remaining = steps.filter((s) => !s.done).length;

  return (
    <>
      <PageHeader title="Getting started" sub={remaining ? `${remaining} of ${steps.length} steps left to set up ${org.name}.` : `${org.name} is set up.`} />
      {org.onboarding_completed_at ? (
        <div className="mb-4">
          <Notice tone="good">Setup was marked complete. This page stays available while you finish any remaining steps.</Notice>
        </div>
      ) : null}
      <div className="grid-main-aside">
        <Panel title="Setup steps" flush>
          <ol className="list-plain list-rows">
            {steps.map((s) => (
              <li key={s.title}>
                <div className="row-between" style={{ alignItems: "flex-start", gap: 16 }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="strong">{s.title}</div>
                    <div className="small ink2">{s.body}</div>
                  </div>
                  {s.done ? (
                    <Badge tone="good">Done</Badge>
                  ) : (
                    <Link className="btn btn-sm" href={s.href}>
                      {s.cta}
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ol>
          {admin && !org.onboarding_completed_at ? (
            <div style={{ padding: "12px 16px" }}>
              <ActionForm action={completeSetupAction} inline>
                <Submit variant={remaining ? "ghost" : "primary"}>{remaining ? "Hide this checklist" : "Finish setup"}</Submit>
              </ActionForm>
            </div>
          ) : null}
        </Panel>

        <Panel title="Company profile">
          {admin ? (
            <ActionForm action={updateOrganizationAction} className="stack">
              <label className="field">
                <span className="field-label">Company name</span>
                <input className="input" name="name" required minLength={2} maxLength={120} defaultValue={org.name} />
              </label>
              <label className="field">
                <span className="field-label">Industry</span>
                <select className="select" name="industry" defaultValue={org.industry}>
                  {Object.entries(INDUSTRIES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Company size</span>
                <select className="select" name="companySize" defaultValue={org.company_size ?? ""}>
                  <option value="">Prefer not to say</option>
                  {COMPANY_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s} people
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Country</span>
                <input className="input" name="country" maxLength={80} defaultValue={org.country ?? ""} />
              </label>
              <label className="field">
                <span className="field-label">Website</span>
                <input className="input" name="website" type="url" maxLength={200} placeholder="https://" defaultValue={org.website ?? ""} />
              </label>
              <div>
                <Submit variant="default">Save profile</Submit>
              </div>
            </ActionForm>
          ) : (
            <p className="small ink2">{org.name}, {INDUSTRIES[org.industry as keyof typeof INDUSTRIES] ?? org.industry}.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
