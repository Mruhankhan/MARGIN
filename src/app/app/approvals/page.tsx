import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listApprovals } from "@/server/services/approvals";
import { can } from "@/server/services/context";
import { db, json } from "@/server/db/client";
import type { Permission } from "@/server/auth/rbac";
import { usd } from "@/shared/money";
import { relative, fmtDateTime } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Badge, Empty, Tabs, Notice } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { decideApprovalAction } from "../actions/other";

export const metadata = { title: "Approval Center" };

const KIND: Record<string, string> = {
  send_message: "Send supplier message",
  policy_exception: "Policy exception",
  accept_offer: "Accept offer",
  contract_execution: "Execute contract",
  purchase_order: "Purchase order",
  purchase_request: "Purchase request",
  award: "Award",
};

const HREF: Record<string, string> = {
  negotiation: "/app/negotiations/",
  contract: "/app/contracts/",
  sourcing_event: "/app/comparisons/",
  purchase_request: "/app/requests/",
};

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ view?: string; decided?: string }> }) {
  const ctx = await requireCtx();
  const { view = "pending", decided } = await searchParams;
  // The outcome of the decision just made, read back from the record (never from the URL).
  const outcome = decided
    ? await db().get<{ title: string; status: string; detail: string | null }>(
        `SELECT a.title, a.status, (SELECT e.detail FROM audit_events e WHERE e.org_id = a.org_id AND e.action IN ('approval.approved', 'approval.rejected') AND e.detail LIKE ? ORDER BY e.created_at DESC LIMIT 1) AS detail
         FROM approvals a WHERE a.org_id = ? AND a.id = ? AND a.decided_by = ?`,
        [`%"approvalId":"${decided.replace(/[^\w]/g, "")}"%`, ctx.orgId, decided, ctx.userId],
      )
    : undefined;
  const outcomeEffects = outcome?.detail ? json.parse<{ effects?: string[] }>(outcome.detail, {}).effects ?? [] : [];
  const items = await listApprovals(ctx, view === "decided" ? "decided" : "pending");
  const drafts = await Promise.all(
    items.map((a) => {
      const messageId = json.parse<Record<string, unknown>>(a.payload, {}).messageId;
      return a.kind === "send_message" && messageId
        ? db().get<{ body: string; subject: string | null }>("SELECT body, subject FROM negotiation_messages WHERE org_id = ? AND id = ?", [ctx.orgId, String(messageId)])
        : Promise.resolve(null);
    }),
  );
  const pendingCount = (await listApprovals(ctx, "pending")).length;
  return (
    <>
      <PageHeader
        title="Approval Center"
        sub="Every message, exception and commitment that needs a person. The server checks your permission, your approval limit and that you did not request the action yourself."
      />
      {outcome ? (
        <div className="mb-4">
          <Notice tone={outcomeEffects.some((e) => /not sent/i.test(e)) ? "warn" : "good"} title={`${outcome.status === "approved" ? "Approved" : outcome.status === "rejected" ? "Rejected" : "Decided"}: ${outcome.title}`}>
            {outcomeEffects.length ? `${outcomeEffects.join(". ")}.` : "The decision was recorded in the audit log."}
          </Notice>
        </div>
      ) : null}
      <Tabs
        current={`/app/approvals?view=${view}`}
        items={[
          { href: "/app/approvals?view=pending", label: "Waiting", count: pendingCount },
          { href: "/app/approvals?view=decided", label: "Decided" },
        ]}
      />
      {items.length === 0 ? (
        <Panel>
          <Empty title={view === "decided" ? "No decisions yet" : "Nothing waiting for approval"}>{view === "decided" ? "Approved and rejected items will be listed here." : "When Margin or a colleague needs sign-off, it appears here."}</Empty>
        </Panel>
      ) : (
        <div className="stack">
          {items.map((a, i) => {
            const payload = json.parse<Record<string, unknown>>(a.payload, {});
            const draft = drafts[i];
            const hasPermission = can(ctx, a.required_permission as Permission);
            const ownRequest = a.requester_user_id === ctx.userId || a.requested_by === ctx.userId || payload.requestedByUser === ctx.userId;
            const overLimit = ["accept_offer", "contract_execution", "purchase_order", "award", "policy_exception", "purchase_request"].includes(a.kind) && a.amount != null && a.amount > ctx.approvalLimit;
            const blockedReason = !hasPermission
              ? `Needs the ${a.required_permission} permission, which your role does not have.`
              : ownRequest
                ? "You requested this, so a different person must decide."
                : overLimit
                  ? `This exceeds your approval limit of ${usd(ctx.approvalLimit)}. You can reject it, but approval needs someone with a higher limit.`
                  : null;
            return (
              <Panel
                key={a.id}
                id={a.id}
                title={a.title}
                note={`${KIND[a.kind] ?? a.kind}. Requested by ${a.requested_by_name ?? a.requested_by} ${relative(a.created_at)}.`}
                actions={
                  <>
                    {a.amount != null ? <Badge dot={false}>{usd(a.amount)}</Badge> : null}
                    <StatusBadge status={a.status} />
                  </>
                }
              >
                <p>{a.summary}</p>
                {draft ? (
                  <div className="mt-3">
                    <div className="small strong mb-4" style={{ marginBottom: 6 }}>
                      Draft to be sent{draft.subject ? `: ${draft.subject}` : ""}
                    </div>
                    <div className="pre" style={{ fontSize: 14 }}>
                      {draft.body}
                    </div>
                  </div>
                ) : null}
                <div className="row wrap mt-3 small ink2" style={{ gap: 16 }}>
                  <span>Requires: {a.required_permission}</span>
                  {HREF[a.entity_type] ? (
                    <Link className="link" href={HREF[a.entity_type] + a.entity_id}>
                      Open the {a.entity_type.replace(/_/g, " ")}
                    </Link>
                  ) : null}
                </div>
                {a.status === "pending" ? (
                  <div className="mt-4" style={{ borderTop: "1px solid var(--line)", paddingTop: 16 }}>
                    {blockedReason ? (
                      <div className="mb-4">
                        <Notice tone="warn">{blockedReason}</Notice>
                      </div>
                    ) : null}
                    {hasPermission && !ownRequest ? (
                      <ActionForm action={decideApprovalAction}>
                        <input type="hidden" name="id" value={a.id} />
                        <label className="field">
                          <span className="field-label">Note</span>
                          <input className="input" name="note" placeholder="Required when rejecting" />
                        </label>
                        <div className="row mt-3">
                          <Submit name="decision" value="approve" disabled={overLimit} pendingText="Recording…">
                            Approve
                          </Submit>
                          <Submit name="decision" value="reject" variant="danger" pendingText="Recording…">
                            Reject
                          </Submit>
                        </div>
                      </ActionForm>
                    ) : null}
                  </div>
                ) : (
                  <p className="small ink2 mt-3">
                    {a.status === "approved" ? "Approved" : a.status === "rejected" ? "Rejected" : "Closed"} by {a.decided_by_name ?? "—"} {a.decided_at ? `on ${fmtDateTime(a.decided_at)}` : ""}
                    {a.decision_note ? `: ${a.decision_note}` : "."}
                  </p>
                )}
              </Panel>
            );
          })}
        </div>
      )}
    </>
  );
}
