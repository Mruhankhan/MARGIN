import "@/styles/screens/workspace.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { commandCenter } from "@/server/services/intelligence";
import { listApprovals } from "@/server/services/approvals";
import { listNegotiations } from "@/server/services/negotiations";
import { listOpportunities } from "@/server/services/intelligence";
import { getPolicy } from "@/server/services/policies";
import { getOrganization, setupProgress } from "@/server/services/organizations";
import { AUTHORITY_LEVELS } from "@/server/domain/policy";
import { usd } from "@/shared/money";
import { fmtDate, relative } from "@/shared/dates";
import { PageHeader, Panel, Metrics, Metric, StatusBadge, Badge, Empty, Notice, Icon } from "@/components/ui";
import { Bars } from "@/components/client/charts";
import { actionLabel } from "@/components/labels";

export const metadata = { title: "Command Center" };

export default async function CommandCenterPage() {
  const ctx = await requireCtx();
  const cc = await commandCenter(ctx);
  const policy = await getPolicy(ctx.orgId);
  const org = await getOrganization(ctx);
  const progress = org.onboarding_completed_at ? null : await setupProgress(ctx);
  const left = progress ? Object.values(progress).filter((v) => !v).length : 0;
  const approvals = (await listApprovals(ctx, "pending")).slice(0, 5);
  const escalated = await listNegotiations(ctx, { status: "escalated" });
  const active = (await listNegotiations(ctx, { status: "open" })).slice(0, 5);
  const opps = (await listOpportunities(ctx, { status: "new" })).slice(0, 4);
  const m = cc.metrics;
  // The figure strip shows once any figure has something to say; an empty workspace leads with setup and the queue.
  const hasFigures = Object.values(m).some((v) => Number(v) > 0);
  const months = cc.monthly.map((r) => ({ label: new Date(r.month + "-01T00:00:00Z").toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }), value: r.spend }));

  return (
    <>
      <PageHeader
        title="Command Center"
        sub={`What needs a decision today across ${ctx.orgName.replace(/\.$/, "")}. AI authority is set to level ${policy.aiAuthorityLevel}, ${AUTHORITY_LEVELS[policy.aiAuthorityLevel].name.toLowerCase()}.`}
        actions={
          <>
            <Link href="/app/requests/new" className="btn btn-primary">
              <Icon name="plus" size={14} />
              New purchase request
            </Link>
          </>
        }
      />
      {policy.emergencyStop ? (
        <div className="mb-4">
          <Notice tone="bad" title="Emergency stop is active">
            AI agents can research and analyze, but cannot send messages or move anything toward a commitment. <Link className="link" href="/app/policies">Release it in Policies</Link>.
          </Notice>
        </div>
      ) : null}

      {progress && left ? (
        <div className="mb-4">
          <Notice tone="info" title={`${left} setup step${left === 1 ? "" : "s"} left`}>
            {!progress.supplierAdded ? "Add your first supplier" : !progress.requestCreated ? "Create your first purchase request" : "Finish setting up approvals, people and email"} to start working in Margin.{" "}
            <Link className="link" href="/app/setup">Open Getting started</Link>.
          </Notice>
        </div>
      ) : null}

      <div className="grid-main-aside">
        <div className="stack">
          <Panel title="Needs a decision" note="Approvals and escalations waiting on a person" flush tour="home-decisions" actions={<Link href="/app/approvals" className="btn btn-sm">Approval Center</Link>}>
            {approvals.length === 0 && escalated.length === 0 ? (
              <Empty title="Nothing is waiting on you">New approvals and escalations will appear here.</Empty>
            ) : (
              <ul className="list-plain list-rows ws-queue">
                {escalated.map((n) => (
                  <li key={n.id}>
                    <div className="row-between">
                      <div className="ws-queue-text">
                        <Link href={`/app/negotiations/${n.id}`} className="ws-queue-title link-quiet">
                          {n.supplier_name}: negotiation escalated
                        </Link>
                        <div className="small ink2">{n.reference}. The supplier&apos;s offer includes terms only a person can decide on.</div>
                      </div>
                      <StatusBadge status="escalated" />
                    </div>
                  </li>
                ))}
                {approvals.map((a) => (
                  <li key={a.id}>
                    <div className="row-between">
                      <div className="ws-queue-text">
                        <Link href={`/app/approvals#${a.id}`} className="ws-queue-title link-quiet">
                          {a.title}
                        </Link>
                        <div className="small ink2">
                          {a.amount != null ? `${usd(a.amount)} commitment. ` : ""}Requested by {a.requested_by_name ?? a.requested_by} {relative(a.created_at)}.
                        </div>
                      </div>
                      <Badge tone="warn">Waiting</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Active negotiations" flush actions={<Link href="/app/negotiations" className="btn btn-sm">All negotiations</Link>}>
            {active.length ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>Supplier</th>
                    <th>Status</th>
                    <th className="r">Current offer</th>
                    <th className="r hide-sm">Target</th>
                    <th className="r hide-sm">Annual savings at offer</th>
                  </tr>
                </thead>
                <tbody>
                  {active.map((n) => (
                    <tr key={n.id}>
                      <td>
                        <Link href={`/app/negotiations/${n.id}`} className="cell-main link-quiet">
                          {n.supplier_name}
                        </Link>
                        <div className="cell-sub">{n.reference}</div>
                      </td>
                      <td>
                        <StatusBadge status={n.status} />
                      </td>
                      <td className="r">{usd(n.supplier_price, { cents: true })}</td>
                      <td className="r hide-sm">{usd(n.target_price, { cents: true })}</td>
                      <td className="r hide-sm">{n.potentialSavings != null ? usd(n.potentialSavings) : "Not available"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty title="No open negotiations" action={<Link href="/app/negotiations/new" className="btn">Start a negotiation</Link>} />
            )}
          </Panel>
        </div>

        <div className="stack">
          <Panel title="Renewals ahead" note="Active contracts ending within 120 days" flush>
            {cc.renewals.length ? (
              <ul className="list-plain list-rows">
                {cc.renewals.map((r) => (
                  <li key={r.id}>
                    <Link href={`/app/contracts/${r.id}`} className="strong link-quiet">
                      {r.supplier_name ?? r.title}
                    </Link>
                    <div className="small ink2">
                      Ends {fmtDate(r.end_date)}, in {r.daysLeft} days. {r.auto_renewal ? <strong className="ws-renews">Renews automatically.</strong> : "No automatic renewal."}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No renewals in the next 120 days" />
            )}
          </Panel>

          <Panel title="New opportunities" flush actions={<Link href="/app/opportunities" className="btn btn-sm">View all</Link>}>
            {opps.length ? (
              <ul className="list-plain list-rows">
                {opps.map((o) => (
                  <li key={o.id}>
                    <Link href={`/app/opportunities/${o.id}`} className="strong link-quiet">
                      {o.title}
                    </Link>
                    <div className="small ink2">
                      Est. {usd(o.estimated_annual_savings)} a year, {o.confidence} confidence
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No new opportunities" />
            )}
          </Panel>
        </div>
      </div>

      {hasFigures ? (
        <div className="ws-band">
          <Metrics cols={7}>
            <Metric label="Spend, last 12 months" value={usd(m.spend, { compact: true })} href="/app/reports" />
            <Metric label="Estimated savings" value={usd(m.est, { compact: true })} foot="Open opportunities, unverified" href="/app/opportunities" />
            <Metric label="Realized savings" value={usd(m.realized, { compact: true })} foot="Verified by an approver" href="/app/reports" />
            <Metric label="Active suppliers" value={m.activeSuppliers} href="/app/suppliers" />
            <Metric label="Open negotiations" value={m.activeNeg} href="/app/negotiations" />
            <Metric label="Pending approvals" value={m.pending} href="/app/approvals" tone={m.pending ? "warn" : undefined} />
            <Metric label="Risk alerts" value={m.riskAlerts} foot="High risk, payment holds, slipping delivery" href="/app/performance" tone={m.riskAlerts ? "warn" : undefined} />
          </Metrics>
        </div>
      ) : null}

      <div className="grid-main-aside ws-band">
        <div className="stack">
          <Panel title="Monthly spend" note="Purchase orders, last 12 months">
            {months.length ? <Bars data={months} title="Monthly spend, last 12 months" /> : <Empty title="No purchase orders yet" />}
          </Panel>
        </div>

        <Panel title="Recent activity" flush actions={<Link href="/app/activity" className="btn btn-sm">Audit log</Link>}>
          <ul className="timeline ws-timeline">
            {cc.recentActivity.map((a) => (
              <li key={a.id} data-kind={a.actor_type === "agent" ? "agent" : a.result.includes("block") ? "warn" : undefined}>
                <div className="timeline-title">{actionLabel(a.action)}</div>
                <div className="timeline-meta">
                  {a.actor_label}, {relative(a.created_at)}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
