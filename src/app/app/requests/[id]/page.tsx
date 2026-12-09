import "@/styles/screens/governance.css";
import { db } from "@/server/db/client";
import { recordTitle } from "@/server/services/titles";
import { FileInput } from "@/components/client/file-input";
import "@/styles/screens/suppliers.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { getRequest, EDITABLE_REQUEST_STATUSES } from "@/server/services/procurement";
import { can } from "@/server/services/context";
import { listAudit } from "@/server/services/audit";
import { listDocuments } from "@/server/services/documents";
import { usd, num } from "@/shared/money";
import { fmtDate, relative } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Dl, Empty, Avatar, Metrics, Metric } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { loadOr404 } from "@/components/server/load";
import { actionLabel } from "@/components/labels";
import { createEventAction, setRequestStatusAction, uploadRequestDocumentAction, deleteRequestDocumentAction } from "../../actions/procurement";

const STAGES = [
  { key: "submitted", label: "Submitted" },
  { key: "approval", label: "Approval" },
  { key: "sourcing", label: "Sourcing" },
  { key: "negotiating", label: "Negotiation" },
  { key: "awarded", label: "Awarded" },
  { key: "closed", label: "Complete" },
];

/** Where the request is in its life, from its status. Approval is passed once a request is past pending_approval. */
function stageIndex(status: string): number {
  switch (status) {
    case "pending_approval":
      return 1;
    case "submitted":
      return 2;
    case "sourcing":
      return 2;
    case "negotiating":
      return 3;
    case "awarded":
      return 4;
    case "closed":
      return 5;
    default:
      return -1;
  }
}

function Progress({ status }: { status: string }) {
  const at = stageIndex(status);
  if (at < 0) return null;
  return (
    <ol className="req-track" aria-label="Request progress">
      {STAGES.map((s, i) => {
        const state = i < at || (status === "closed" && i === at) ? "done" : i === at ? "current" : "next";
        const waiting = i === at && status === "pending_approval";
        return (
          <li key={s.key} data-state={state} data-waiting={waiting ? "true" : undefined} aria-current={state === "current" ? "step" : undefined}>
            <span className="req-track-dot" aria-hidden="true" />
            <span className="req-track-label">{s.label}</span>
            {waiting ? <span className="req-track-note">Waiting for a person</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: await recordTitle("request", (await params).id, "Purchase request") };
}

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { request: r, items, events, negotiations } = await loadOr404(() => getRequest(ctx, id));
  const [history, files] = await Promise.all([listAudit(ctx, { entityId: id, limit: 30 }), listDocuments(ctx, "purchase_request", id)]);
  const rejection = r.status === "rejected" ? await db().get<{ decision_note: string | null }>("SELECT decision_note FROM approvals WHERE org_id = ? AND entity_id = ? AND kind = 'purchase_request' AND status = 'rejected' ORDER BY decided_at DESC LIMIT 1", [ctx.orgId, r.id]) : null;
  const canFiles = can(ctx, "requests.create") && (r.requester_id === ctx.userId || can(ctx, "sourcing.manage"));
  const canSource = can(ctx, "sourcing.manage");
  const open = !["closed", "cancelled"].includes(r.status);
  const editable = EDITABLE_REQUEST_STATUSES.includes(r.status) && (r.requester_id === ctx.userId || canSource) && can(ctx, "requests.create") && !events.length && !negotiations.length;
  return (
    <>
      <PageHeader
        title={r.title}
        crumbs={[{ href: "/app/requests", label: "Purchase Requests" }]}
        sub={
          <span className="req-byline">
            <span className="tnum">{r.reference}</span>
            {r.requester_name ? <Avatar name={r.requester_name} size="sm" person /> : null}
            <span>
              Requested by {r.requester_name ?? "unknown"} {relative(r.created_at)}
            </span>
            <StatusBadge status={r.status} />
          </span>
        }
        actions={
          open ? (
            <>
              {editable ? (
                <Link className="btn" href={`/app/requests/${r.id}/edit`}>
                  Edit
                </Link>
              ) : null}
              {canSource && !["pending_approval", "rejected"].includes(r.status) ? (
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
      <Progress status={r.status} />
      <Metrics cols={4}>
        <Metric
          label={r.budget_total != null ? "Budget" : "Estimated value"}
          value={r.budget_total != null ? usd(r.budget_total) : r.estimated_unit_price != null ? usd(r.estimated_unit_price * r.quantity) : "Not set"}
          foot={r.budget_total != null ? "Internal, not shared with suppliers" : r.estimated_unit_price != null ? `${usd(r.estimated_unit_price, { cents: true })} a unit, estimated` : "Add a budget or an estimate"}
        />
        <Metric label="Quantity" value={`${num(r.quantity)} ${r.unit}`} foot={r.recurrence !== "one_time" ? `Every ${r.recurrence}` : "One time"} />
        <Metric label="Needed by" value={r.needed_by ? fmtDate(r.needed_by) : "Not set"} foot={r.delivery_location || "No delivery location"} />
        <Metric label="Department" value={r.department} foot={r.category} />
      </Metrics>
      <div className="grid-main-aside">
        <div className="stack">
          <Panel title="Requirement">
            <Dl
              items={[
                ["Category", r.category],
                ["Delivery location", r.delivery_location || "Not set"],
                ["Maximum lead time", r.max_lead_time_days ? `${r.max_lead_time_days} days` : "Not set"],
                ["Required certifications", r.certs.length ? r.certs.join(", ") : "None"],
              ]}
            />
            {r.specifications ? (
              <>
                <h3 className="gov-subhead">Specifications</h3>
                <p className="mt-1 gov-prewrap">{r.specifications}</p>
              </>
            ) : null}
            {r.description ? (
              <>
                <h3 className="gov-subhead">Context</h3>
                <p className="mt-1 ink2">{r.description}</p>
              </>
            ) : null}
          </Panel>
          <Panel title="Attachments" flush note="Drawings, specifications and reference quotes. Downloads are limited to your organization.">
            {files.length ? (
              <ul className="list-plain list-rows">
                {files.map((doc) => (
                  <li key={doc.id} className="sup-doc">
                    <span className="sup-doc-main">
                      <a className="link strong" href={`/app/documents/${doc.id}`}>
                        {doc.file_name}
                      </a>
                      <span className="xs muted sup-doc-meta">
                        {Math.max(1, Math.round(doc.size_bytes / 1024))} KB, {fmtDate(doc.created_at)}
                        {doc.uploaded_by_name ? ` by ${doc.uploaded_by_name}` : ""}
                      </span>
                    </span>
                    {canFiles ? (
                      <ActionForm action={deleteRequestDocumentAction} inline confirm={`Remove ${doc.file_name}?`}>
                        <input type="hidden" name="documentId" value={doc.id} />
                        <Submit size="sm" variant="ghost">Remove</Submit>
                      </ActionForm>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No attachments">Attach drawings or specifications so suppliers and approvers see the same details.</Empty>
            )}
            {canFiles && open ? (
              <div className="sup-panel-foot">
                <ActionForm action={uploadRequestDocumentAction} resetOnSuccess>
                  <input type="hidden" name="requestId" value={r.id} />
                  <label className="field">
                    <span className="field-label">Attach a PDF, DOCX or TXT file (up to 4 MB)</span>
                    <FileInput className="input" name="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" required />
                  </label>
                  <div className="mt-2">
                    <Submit size="sm" variant="default" pendingText="Uploading…">Attach</Submit>
                  </div>
                </ActionForm>
              </div>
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
                      <td className="tnum">{e.response_due ? fmtDate(e.response_due) : <span className="muted">Not set</span>}</td>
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
              <table className="table">
                <thead>
                  <tr>
                    <th>Supplier</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {negotiations.map((n) => (
                    <tr key={n.id}>
                      <td>
                        <Link className="cell-main link-quiet" href={`/app/negotiations/${n.id}`}>
                          {n.supplier_name}, {n.reference}
                        </Link>
                      </td>
                      <td>
                        <StatusBadge status={n.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          ) : null}
        </div>
        <div className="stack">
          <Panel title="Approval">
            <p className="gov-approval-state" data-state={r.status === "pending_approval" ? "pending" : undefined}>
              {r.status === "pending_approval"
                ? "Waiting for someone whose approval limit covers the estimated value. Sourcing can start once it's approved."
                : r.status === "rejected"
                  ? `Rejected${rejection?.decision_note ? `: "${rejection.decision_note}"` : "."} Edit or reopen it to route it again.`
                  : r.status === "cancelled"
                    ? "Cancelled."
                    : ["approved", "sourcing", "negotiating", "awarded", "closed"].includes(r.status)
                      ? "Approved under your organization's rules."
                      : "Submitted. Its approval status will show here once it has been routed."}
            </p>
            {r.approval_id && r.status === "pending_approval" ? (
              <p className="mt-2">
                <Link className="link small" href={`/app/approvals?focus=${r.approval_id}`}>
                  Open the approval
                </Link>
              </p>
            ) : null}
            {can(ctx, "requests.create") && (r.requester_id === ctx.userId || can(ctx, "sourcing.manage")) ? (
              <div className="gov-approval-actions">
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
          <Panel title="Line items" flush>
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="r">Quantity</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td className="cell-main">{i.name}</td>
                    <td className="r">
                      {num(i.quantity)} {i.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          <Panel title="History" flush>
            {history.length ? (
              <ul className="timeline gov-timeline">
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
