import { requireCtx } from "@/server/auth/session";
import { getPolicy } from "@/server/services/policies";
import { can } from "@/server/services/context";
import { db } from "@/server/db/client";
import { AUTHORITY_LEVELS, PROHIBITABLE_CLAUSES, type AuthorityLevel } from "@/server/domain/policy";
import { SCORING_FACTORS } from "@/server/domain/scoring";
import { PERMISSIONS, ROLES, type Permission } from "@/server/auth/rbac";
import { usd } from "@/shared/money";
import { relative } from "@/shared/dates";
import { PageHeader, Panel, Notice, Tabs, Icon } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { updatePolicyAction, emergencyStopAction } from "../actions/other";

export const metadata = { title: "Policies & Permissions" };

export default async function PoliciesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const ctx = await requireCtx();
  const { view = "policy" } = await searchParams;
  const p = await getPolicy(ctx.orgId);
  const manage = can(ctx, "policies.manage");
  const users = await db().all<{ id: string; name: string; title: string | null; role: string; approval_limit: number; email: string }>("SELECT id, name, title, role, approval_limit, email FROM users WHERE org_id = ? ORDER BY name", [ctx.orgId]);
  const disabled = !manage;

  return (
    <>
      <PageHeader
        title="Policies & Permissions"
        sub={`The rules every agent and person works inside. Version ${p.version}${p.updatedBy ? `, last changed by ${p.updatedBy} ${relative(p.updatedAt)}` : ""}. Policies are read from here on every check; nothing a supplier writes can change them.`}
      />

      <Panel className="mb-4">
        <div className="row-between wrap">
          <div style={{ maxWidth: 680 }}>
            <div className="row" style={{ gap: 8 }}>
              <Icon name="stop" />
              <h2 className="panel-title">Emergency stop</h2>
            </div>
            <p className="small ink2 mt-1">
              {p.emergencyStop
                ? "Active. Agents can still research and analyze, but no message is sent and nothing moves toward a commitment until a person releases the stop."
                : "Halts every AI-initiated send and commitment step immediately, across all negotiations. Research and analysis continue."}
            </p>
          </div>
          {manage ? (
            <ActionForm action={emergencyStopAction} inline confirm={p.emergencyStop ? "Release the emergency stop?" : "Stop all AI-initiated actions now?"}>
              <input type="hidden" name="on" value={p.emergencyStop ? "0" : "1"} />
              <Submit variant={p.emergencyStop ? "default" : "danger"}>{p.emergencyStop ? "Release emergency stop" : "Activate emergency stop"}</Submit>
            </ActionForm>
          ) : (
            <span className="small ink2">Only people with policies.manage can use this.</span>
          )}
        </div>
      </Panel>

      <Tabs
        current={`/app/policies?view=${view}`}
        items={[
          { href: "/app/policies?view=policy", label: "Commercial policy" },
          { href: "/app/policies?view=people", label: "People and approval limits", count: users.length },
          { href: "/app/policies?view=roles", label: "Roles" },
        ]}
      />

      {view === "people" ? (
        <Panel flush note="Roles and limits are assigned by an administrator. Approvals above a person's limit are refused by the server.">
          <table className="table">
            <thead>
              <tr>
                <th>Person</th>
                <th>Role</th>
                <th className="r">Approval limit</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="cell-main">{u.name}</div>
                    <div className="cell-sub">
                      {u.title}, {u.email}
                    </div>
                  </td>
                  <td>{ROLES[u.role]?.name ?? u.role}</td>
                  <td className="r">{u.approval_limit ? usd(u.approval_limit) : <span className="muted">None</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : view === "roles" ? (
        <Panel flush note="Roles are defined in code and reviewed like any other change.">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Permission</th>
                  {Object.values(ROLES).map((r) => (
                    <th key={r.name} style={{ textAlign: "center" }}>
                      {r.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(Object.keys(PERMISSIONS) as Permission[]).map((perm) => (
                  <tr key={perm}>
                    <td>
                      <div className="cell-main">{PERMISSIONS[perm]}</div>
                      <div className="cell-sub">{perm}</div>
                    </td>
                    {Object.values(ROLES).map((r) => (
                      <td key={r.name} style={{ textAlign: "center" }}>
                        {r.permissions.includes(perm) ? (
                          <span className="pos" aria-label="Granted">
                            <Icon name="check" size={14} />
                          </span>
                        ) : (
                          <span className="muted" aria-label="Not granted">
                            —
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : (
        <ActionForm action={updatePolicyAction}>
          {!manage ? (
            <div className="mb-4">
              <Notice tone="info">You can view the policy. Changing it needs policies.manage.</Notice>
            </div>
          ) : null}
          <fieldset disabled={disabled} style={{ border: 0, padding: 0, margin: 0 }}>
            <div className="grid-2">
              <Panel title="AI authority">
                <div style={{ display: "grid", gap: 10 }}>
                  {([1, 2, 3, 4] as AuthorityLevel[]).map((lvl) => (
                    <label key={lvl} className="checkline" style={{ alignItems: "flex-start", opacity: lvl === 4 ? 0.6 : 1 }}>
                      <input type="radio" name="aiAuthorityLevel" value={lvl} defaultChecked={p.aiAuthorityLevel === lvl} disabled={lvl === 4} />
                      <span>
                        <span className="strong">
                          Level {lvl}: {AUTHORITY_LEVELS[lvl].name}
                        </span>
                        <br />
                        <span className="small ink2">{AUTHORITY_LEVELS[lvl].description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </Panel>
              <Panel title="Financial limits">
                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Maximum unit price</span>
                    <input className="input" name="maxUnitPrice" type="number" step="0.01" min="0" defaultValue={p.maxUnitPrice ?? ""} placeholder="No ceiling" />
                  </label>
                  <label className="field">
                    <span className="field-label">Approval needed above</span>
                    <input className="input" name="approvalThreshold" type="number" min="0" defaultValue={p.approvalThreshold} required />
                    <span className="field-hint">Annual value; every acceptance needs approval regardless.</span>
                  </label>
                  <label className="field">
                    <span className="field-label">Maximum purchase total</span>
                    <input className="input" name="maxTotalPurchase" type="number" min="1" defaultValue={p.maxTotalPurchase} required />
                  </label>
                  <label className="field">
                    <span className="field-label">Maximum contract value</span>
                    <input className="input" name="maxContractValue" type="number" min="1" defaultValue={p.maxContractValue} required />
                  </label>
                  <label className="field">
                    <span className="field-label">Maximum contract length (months)</span>
                    <input className="input" name="maxContractMonths" type="number" min="1" max="120" defaultValue={p.maxContractMonths} required />
                  </label>
                  <label className="field">
                    <span className="field-label">Delegated rounds</span>
                    <input className="input" name="delegatedMaxRounds" type="number" min="1" max="10" defaultValue={p.delegatedMaxRounds} required />
                  </label>
                </div>
              </Panel>
              <Panel title="Terms and suppliers">
                <div style={{ display: "grid", gap: 12 }}>
                  <label className="field">
                    <span className="field-label">Permitted payment terms</span>
                    <input className="input" name="permittedPaymentTerms" defaultValue={p.permittedPaymentTerms.join(", ")} required />
                    <span className="field-hint">Comma separated, in the form Net 30.</span>
                  </label>
                  <label className="field">
                    <span className="field-label">Required certifications</span>
                    <input className="input" name="requiredCertifications" defaultValue={p.requiredCertifications.join(", ")} />
                  </label>
                  <label className="checkline">
                    <input type="checkbox" name="approvedSuppliersOnly" defaultChecked={p.approvedSuppliersOnly} /> Commit only to approved or preferred suppliers
                  </label>
                  <div className="field">
                    <span className="field-label">Channels agents may use</span>
                    <div className="row" style={{ gap: 16 }}>
                      {["email", "portal"].map((c) => (
                        <label key={c} className="checkline">
                          <input type="checkbox" name="allowedChannels" value={c} defaultChecked={p.allowedChannels.includes(c)} />
                          {c === "email" ? "Email" : "Supplier portal"}
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              </Panel>
              <Panel title="Prohibited clauses" note="Never offered or accepted by an agent; escalated when a supplier proposes them">
                <div style={{ display: "grid", gap: 8 }}>
                  {Object.entries(PROHIBITABLE_CLAUSES).map(([k, label]) => (
                    <label key={k} className="checkline">
                      <input type="checkbox" name="prohibitedClauses" value={k} defaultChecked={p.prohibitedClauses.includes(k as keyof typeof PROHIBITABLE_CLAUSES)} />
                      {label}
                    </label>
                  ))}
                </div>
              </Panel>
            </div>
            <Panel title="Supplier scoring weights" note="Relative weights; they do not need to add up to 100" className="mt-4">
              <div className="grid-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
                {(Object.keys(SCORING_FACTORS) as (keyof typeof SCORING_FACTORS)[]).map((f) => (
                  <label key={f} className="field">
                    <span className="field-label">{SCORING_FACTORS[f]}</span>
                    <input className="input" name={`w_${f}`} type="number" min="0" max="100" defaultValue={p.scoringWeights[f]} />
                  </label>
                ))}
              </div>
            </Panel>
            {manage ? (
              <div className="form-actions">
                <Submit pendingText="Saving…">Save policy</Submit>
              </div>
            ) : null}
          </fieldset>
        </ActionForm>
      )}
    </>
  );
}
