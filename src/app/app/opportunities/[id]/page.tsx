import "@/styles/screens/intel.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { getOpportunity } from "@/server/services/intelligence";
import { can } from "@/server/services/context";
import { usd } from "@/shared/money";
import { fmtDate } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Badge, Dl, Notice, Empty, statusLabel } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { loadOr404 } from "@/components/server/load";
import { KIND_LABEL } from "@/components/labels";
import { setOpportunityStatusAction, recordSavingsAction } from "../../actions/other";

export default async function OpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const o = await loadOr404(() => getOpportunity(ctx, id));
  const manage = can(ctx, "negotiations.manage");
  return (
    <>
      <PageHeader
        title={o.title}
        crumbs={[{ href: "/app/opportunities", label: "Opportunities" }]}
        sub={
          <span className="row wrap">
            <span>{KIND_LABEL[o.kind] ?? o.kind}</span>
            <StatusBadge status={o.status} />
            <Badge tone={o.confidence === "high" ? "good" : o.confidence === "medium" ? "info" : "neutral"}>{statusLabel(o.confidence)} confidence</Badge>
          </span>
        }
        actions={
          manage && o.supplier_id && !["dismissed", "realized"].includes(o.status) ? (
            <Link className="btn" href={`/app/negotiations/new?supplier=${o.supplier_id}`}>
              Negotiate with {o.supplier_name}
            </Link>
          ) : null
        }
      />
      <div className="grid-main-aside">
        <div className="stack">
          <Panel title="What Margin found">
            <p>{o.description}</p>
            <div className="int-compare">
              <div>
                <div className="small strong">Today</div>
                <p className="small ink2 mt-1">{o.baseline}</p>
              </div>
              <div>
                <div className="small strong">Alternative</div>
                <p className="small ink2 mt-1">{o.alternative}</p>
              </div>
            </div>
          </Panel>
          <Panel title="Evidence" note="The records this finding is computed from" flush>
            {o.evidenceList.length ? (
              <table className="table">
                <tbody>
                  {o.evidenceList.map((e, i) => (
                    <tr key={i}>
                      <td className="int-evidence-label">{e.label}</td>
                      <td className="tnum">{e.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty title="No evidence recorded">The purchase orders, quotations and contracts behind a finding are listed here.</Empty>
            )}
          </Panel>
          <Panel title="Method and risks">
            <Dl
              items={[
                ["How the estimate was calculated", o.methodology],
                ["Risks", o.risks],
                ["Recommended action", o.recommended_action],
                ["Approval needed", o.approval_required],
              ]}
            />
          </Panel>
        </div>
        <div className="stack">
          {manage && o.status !== "realized" ? (
            <Panel title="Status">
              <ActionForm action={setOpportunityStatusAction} inline>
                <input type="hidden" name="id" value={o.id} />
                {o.status !== "reviewing" ? (
                  <Submit size="sm" variant="default" name="status" value="reviewing">
                    Start review
                  </Submit>
                ) : null}
                {o.status !== "accepted" ? (
                  <Submit size="sm" name="status" value="accepted">
                    Accept
                  </Submit>
                ) : null}
                {o.status !== "dismissed" ? (
                  <Submit size="sm" variant="ghost" name="status" value="dismissed">
                    Dismiss
                  </Submit>
                ) : (
                  <Submit size="sm" variant="default" name="status" value="new">
                    Reopen
                  </Submit>
                )}
              </ActionForm>
            </Panel>
          ) : null}
          <Panel title="Savings">
            <div className="int-figure">
              <div className="int-figure-label">Estimated, per year</div>
              <div className="price-big">{o.estimated_annual_savings ? usd(o.estimated_annual_savings) : "None"}</div>
              <p className="xs muted mt-1">An estimate from your own data. It becomes realized savings only when an approver records the verified amount.</p>
            </div>
            {o.realized_savings != null ? (
              <div className="int-figure">
                <div className="int-figure-label">Realized, verified by {o.realized_verified_by_name ?? "an approver"}</div>
                <div className="price-big pos">{usd(o.realized_savings)}</div>
              </div>
            ) : null}
          </Panel>
          {can(ctx, "commitments.approve") && o.status === "accepted" ? (
            <Panel title="Record realized savings">
              <ActionForm action={recordSavingsAction}>
                <input type="hidden" name="id" value={o.id} />
                <label className="field">
                  <span className="field-label">Verified annual savings (USD)</span>
                  <input className="input" name="amount" type="number" min="0" step="any" required />
                  <span className="field-hint">Enter the amount confirmed against invoices or the signed price, not the estimate.</span>
                </label>
                <div className="mt-2">
                  <Submit variant="default">Record as realized</Submit>
                </div>
              </ActionForm>
            </Panel>
          ) : null}
          {!can(ctx, "commitments.approve") && o.status === "accepted" ? <Notice tone="info">An approver with commitment authority records realized savings.</Notice> : null}
          <p className="xs muted">Found {fmtDate(o.detected_at)}.</p>
        </div>
      </div>
    </>
  );
}
