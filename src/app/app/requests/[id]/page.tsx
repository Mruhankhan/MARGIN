import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { getRequest } from "@/server/services/procurement";
import { can } from "@/server/services/context";
import { listAudit } from "@/server/services/audit";
import { usd, num } from "@/shared/money";
import { fmtDate, relative } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Dl, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { loadOr404 } from "@/components/server/load";
import { actionLabel } from "@/components/labels";
import { createEventAction, setRequestStatusAction } from "../../actions/procurement";

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { request: r, items, events, negotiations } = await loadOr404(() => getRequest(ctx, id));
  const history = await listAudit(ctx, { entityId: id, limit: 30 });
  const canSource = can(ctx, "sourcing.manage");
  const open = !["closed", "cancelled"].includes(r.status);
  return (
    <>
      <PageHeader
        title={r.title}
        crumbs={[{ href: "/app/requests", label: "Purchase Requests" }]}
        sub={
          <>
            {r.reference}, requested by {r.requester_name ?? "unknown"} {relative(r.created_at)}. <StatusBadge status={r.status} />
          </>
        }
        actions={
          open ? (
            <>
              {canSource ? (
                <ActionForm action={createEventAction} inline>
                  <input type="hidden" name="requestId" value={r.id} />
                  <Submit pendingText="Creating…">{events.length ? "New sourcing event" : "Start sourcing"}</Submit>
                </ActionForm>
              ) : null}
              {can(ctx, "negotiations.manage") ? (
                <Link className="btn" href={`/app/negotiations/new?request=${r.id}`}>
                  Negotiate with a supplier
                </Link>
              ) : null}
            </>
          ) : null
        }
      />
      <div className="grid-main-aside">
        <div className="stack">
          <Panel title="Requirement">
            <Dl
              items={[
                ["Category", r.category],
                ["Department", r.department],
                ["Quantity", `${num(r.quantity)} ${r.unit}${r.recurrence !== "one_time" ? ` every ${r.recurrence}` : ", one time"}`],
                ["Needed by", fmtDate(r.needed_by)],
                ["Delivery location", r.delivery_location],
                ["Budget", r.budget_total != null ? `${usd(r.budget_total)} (internal, not shared with suppliers)` : "Not set"],
                ["Maximum lead time", r.max_lead_time_days ? `${r.max_lead_time_days} days` : "Not set"],
                ["Required certifications", r.certs.length ? r.certs.join(", ") : "None"],
              ]}
            />
            {r.specifications ? (
              <>
                <h3 className="small strong mt-4">Specifications</h3>
                <p className="mt-1" style={{ whiteSpace: "pre-wrap" }}>
                  {r.specifications}
                </p>
              </>
            ) : null}
            {r.description ? (
              <>
                <h3 className="small strong mt-4">Context</h3>
                <p className="mt-1 ink2">{r.description}</p>
              </>
            ) : null}
          </Panel>
          <Panel title="Sourcing events" flush>
            {events.length ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Status</th>
                    <th>Responses due</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <Link className="cell-main link-quiet" href={`/app/sourcing/${e.id}`}>
                          {e.reference}
                        </Link>
                        <div className="cell-sub">{e.title}</div>
                      </td>
                      <td>
                        <StatusBadge status={e.status} />
                      </td>
                      <td>{fmtDate(e.response_due)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty title="Not sourced yet">Start sourcing to invite suppliers and collect proposals.</Empty>
            )}
          </Panel>
          {negotiations.length ? (
            <Panel title="Negotiations" flush>
              <ul className="list-plain list-rows">
                {negotiations.map((n) => (
                  <li key={n.id} className="row-between">
                    <Link className="strong link-quiet" href={`/app/negotiations/${n.id}`}>
                      {n.supplier_name}, {n.reference}
                    </Link>
                    <StatusBadge status={n.status} />
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
        <div className="stack">
          <Panel title="Line items" flush>
            <ul className="list-plain list-rows">
              {items.map((i) => (
                <li key={i.id}>
                  <div className="strong">{i.name}</div>
                  <div className="small ink2">
                    {num(i.quantity)} {i.unit}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Approval">
            <p className="small ink2">
              {r.status === "pending_approval"
                ? "Waiting for someone whose approval limit covers the estimated value. Sourcing can start once it's approved."
                : r.status === "rejected"
                  ? "Rejected. The approver's reason is in the history below. You can reopen it to route it again."
                  : r.status === "cancelled"
                    ? "Cancelled."
                    : "Approved under your organization's rules."}
            </p>
            {r.approval_id && r.status === "pending_approval" ? (
              <Link className="link small" href={`/app/approvals?focus=${r.approval_id}`}>
                Open the approval
              </Link>
            ) : null}
            {can(ctx, "requests.create") && (r.requester_id === ctx.userId || can(ctx, "sourcing.manage")) ? (
              <div className="row mt-3" style={{ gap: 8, flexWrap: "wrap" }}>
                {!["awarded", "closed", "cancelled"].includes(r.status) ? (
                  <ActionForm action={setRequestStatusAction} inline confirm="Cancel this request? Any pending approval is withdrawn.">
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="action" value="cancel" />
                    <Submit size="sm" variant="ghost">Cancel request</Submit>
                  </ActionForm>
                ) : null}
                {["cancelled", "rejected"].includes(r.status) ? (
                  <ActionForm action={setRequestStatusAction} inline>
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="action" value="reopen" />
                    <Submit size="sm" variant="default">Reopen</Submit>
                  </ActionForm>
                ) : null}
                {r.status === "awarded" ? (
                  <ActionForm action={setRequestStatusAction} inline>
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="action" value="close" />
                    <Submit size="sm" variant="default">Mark complete</Submit>
                  </ActionForm>
                ) : null}
              </div>
            ) : null}
          </Panel>
          <Panel title="History" flush>
            {history.length ? (
              <ul className="timeline" style={{ padding: "16px 16px 0" }}>
                {history.map((h) => (
                  <li key={h.id} data-kind={h.actor_type === "agent" ? "agent" : undefined}>
                    <div className="timeline-title">{actionLabel(h.action)}</div>
                    <div className="timeline-meta">
                      {h.actor_label}, {relative(h.created_at)}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No history recorded" />
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
