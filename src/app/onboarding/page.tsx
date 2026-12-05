import Link from "next/link";
import { AuthFrame } from "@/components/auth";
import { ActionForm, Submit } from "@/components/client/action-form";
import { membershipsFor, requireSession } from "@/server/auth/session";
import { COMPANY_SIZES, INDUSTRIES } from "@/server/services/organizations";
import { createOrganizationAction } from "../account-actions";

export const metadata = { title: "Create your organization" };
export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const session = await requireSession();
  const existing = await membershipsFor(session.account.id);
  return (
    <AuthFrame
      side={
        <>
          <h2>Tell Margin about your company.</h2>
          <p className="mt-3" style={{ color: "#b5bab4", maxWidth: "40ch" }}>
            The limits you set here apply from the first request. Anything above the approval threshold waits for a person whose approval limit covers it. You can change all of it later under Policies.
          </p>
        </>
      }
    >
      <h1 className="display" style={{ fontSize: 30, fontWeight: 400, marginBottom: 6 }}>
        Create your organization
      </h1>
      <p className="small ink2" style={{ marginBottom: 20 }}>
        Signed in as {session.account.email}. You’ll be this organization’s administrator.
      </p>
      {existing.length ? (
        <div className="notice" style={{ marginBottom: 16 }}>
          You already belong to {existing.map((m) => m.org_name).join(", ")}.{" "}
          <Link className="link" href="/select-organization">
            Open an existing organization
          </Link>{" "}
          instead, or create a new one below. To join a colleague’s organization, ask them for an invitation.
        </div>
      ) : null}
      <ActionForm action={createOrganizationAction} className="stack">
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small strong" style={{ marginBottom: 8 }}>
            Company
          </legend>
          <label className="field">
            <span className="field-label">Company name</span>
            <input className="input" name="name" required minLength={2} maxLength={120} autoComplete="organization" />
          </label>
          <label className="field">
            <span className="field-label">Industry</span>
            <select className="select" name="industry" required defaultValue="manufacturing">
              {Object.entries(INDUSTRIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <div className="grid-2" style={{ gap: 12 }}>
            <label className="field">
              <span className="field-label">Company size</span>
              <select className="select" name="companySize" defaultValue="">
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
              <input className="input" name="country" maxLength={80} autoComplete="country-name" />
            </label>
          </div>
          <label className="field">
            <span className="field-label">Website (optional)</span>
            <input className="input" name="website" type="url" placeholder="https://" maxLength={200} />
          </label>
          <label className="field">
            <span className="field-label">Your job title (optional)</span>
            <input className="input" name="title" maxLength={80} autoComplete="organization-title" />
          </label>
        </fieldset>
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small strong" style={{ marginBottom: 8 }}>
            Spending limits
          </legend>
          <label className="field">
            <span className="field-label">Approval threshold (USD)</span>
            <input className="input" name="approvalThreshold" type="number" min={0} step="1" defaultValue={5000} required />
            <span className="field-hint">Requests and orders at or below this are approved automatically and recorded. Above it, a person must approve.</span>
          </label>
          <div className="grid-2" style={{ gap: 12 }}>
            <label className="field">
              <span className="field-label">Largest single purchase (USD)</span>
              <input className="input" name="maxTotalPurchase" type="number" min={1} step="1" defaultValue={100000} required />
            </label>
            <label className="field">
              <span className="field-label">Largest contract value (USD)</span>
              <input className="input" name="maxContractValue" type="number" min={1} step="1" defaultValue={250000} required />
            </label>
          </div>
          <label className="field">
            <span className="field-label">Your own approval limit (USD)</span>
            <input className="input" name="approvalLimit" type="number" min={0} step="1" defaultValue={0} required />
            <span className="field-hint">The most you can approve yourself. After setup, only another administrator can change it.</span>
          </label>
        </fieldset>
        <Submit pendingText="Creating…">Create organization</Submit>
      </ActionForm>
    </AuthFrame>
  );
}
