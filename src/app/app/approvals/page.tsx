import "@/styles/screens/governance.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listApprovals } from "@/server/services/approvals";
import { can } from "@/server/services/context";
import { db, json } from "@/server/db/client";
import { PERMISSIONS, type Permission } from "@/server/auth/rbac";
import { usd } from "@/shared/money";
import { relative, fmtDateTime } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Empty, Tabs, Notice } from "@/components/ui";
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

/** Kinds that commit money, so the approver's limit applies. */
const COMMITMENT_KINDS = ["accept_offer", "contract_execution", "purchase_order", "award", "policy_exception", "purchase_request"];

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
        <div className="gov-outcome">
          <Notice tone={outcomeEffects.some((e) => /not sent/i.test(e)) ? "warn" : "good"} title={`${outcome.status === "approved" ? "Approved" : outcome.status === "rejected" ? "Rejected" : "Decided"}: ${outcome.title}`}>
            {outcomeEffects.length ? `${outcomeEffects.join(". ")}.` : "The decision was recorded in the audit log."}
          </Notice>
        </div>
      ) : null}
      <div data-tour="approvals-list">
      <Tabs
        current={`/app/approvals?view=${view}`}
        items={[
          { href: "/app/approvals?view=pending", label: "Waiting", count: pendingCount },
          { href: "/app/approvals?view=decided", label: "Decided" },
        ]}
      />
      </div>
      {items.length === 0 ? (
        <Panel>
          <Empty title={view === "decided" ? "No decisions yet" : "Nothing waiting for approval"}>{view === "decided" ? "Approved and rejected items will be listed here." : "When Margin or a colleague needs sign-off, it appears here."}</Empty>
        </Panel>
      ) : (
        <div className="gov-queue">
          {items.map((a, i) => {
            const payload = json.parse<Record<string, unknown>>(a.payload, {});
            const draft = drafts[i];
            const hasPermission = can(ctx, a.required_permission as Permission);
            const ownRequest = a.requester_user_id === ctx.userId || a.requested_by === ctx.userId || payload.requestedByUser === ctx.userId;
            const overLimit = COMMITMENT_KINDS.includes(a.kind) && a.amount != null && a.amount > ctx.approvalLimit;
            // With no amount the limit can't be checked, so only an administrator may approve (the server enforces this too).
            const needsAdmin = COMMITMENT_KINDS.includes(a.kind) && a.amount == null && ctx.role !== "admin";
            const blockedReason = !hasPermission
              ? `Needs the ${a.required_permission} permission, which your role does not have.`
              : ownRequest
                ? "You requested this, so a different person must decide."
                : overLimit
                  ? `This exceeds your approval limit of ${usd(ctx.approvalLimit)}. You can reject it, but approval needs someone with a higher limit.`
                  : needsAdmin
                    ? "This commitment has no stated amount, so it can't be checked against your limit. You can reject it, but an administrator must approve it."
                    : null;
            const limitApplies = a.status === "pending" && COMMITMENT_KINDS.includes(a.kind);
            return (
              <section key={a.id} id={a.id} className="panel gov-decision" data-current={i === 0 && a.status === "pending" ? "true" : undefined} aria-labelledby={`${a.id}-title`}>
                <header className="gov-decision-head">
                  <div>
                    <h2 className="gov-decision-title" id={`${a.id}-title`}>
                      {a.title}
                    </h2>
                    <p className="gov-decision-meta">
                      {KIND[a.kind] ?? a.kind}. Requested by {a.requested_by_name ?? a.requested_by} {relative(a.created_at)}.
                    </p>
                  </div>
                  <StatusBadge status={a.status} />
                </header>
                <div className="gov-decision-body" data-figure={a.amount != null ? undefined : "false"}>
                  <div>
                    <p className="gov-decision-summary">{a.summary}</p>
                    {draft ? (
                      <div className="gov-draft">
                        <div className="gov-draft-label">Draft to be sent{draft.subject ? `: ${draft.subject}` : ""}</div>
                        <div className="pre gov-draft-body">{draft.body}</div>
                      </div>
                    ) : null}
                    <div className="gov-decision-refs">
                      <span>Requires the permission “{PERMISSIONS[a.required_permission as Permission] ?? a.required_permission}”</span>
                      {HREF[a.entity_type] ? (
                        <Link className="link" href={HREF[a.entity_type] + a.entity_id}>
                          Open the {a.entity_type.replace(/_/g, " ")}
                        </Link>
                      ) : null}
                    </div>
                  </div>
                  {a.amount != null ? (
                    <dl className="gov-figure">
                      <div>
                        <dt>Amount</dt>
                        <dd className="gov-figure-amount">{usd(a.amount)}</dd>
                      </div>
                      {limitApplies ? (
                        <div>
                          <dt>Your approval limit</dt>
                          <dd className="gov-figure-limit" data-over={overLimit ? "true" : undefined}>
                            {usd(ctx.approvalLimit)}
                          </dd>
                        </div>
                      ) : null}
                    </dl>
                  ) : null}
                </div>
                {a.status === "pending" ? (
                  <div className="gov-decide">
                    {blockedReason ? (
                      <div className="gov-decide-blocked">
                        <Notice tone="warn">{blockedReason}</Notice>
                      </div>
                    ) : null}
                    {hasPermission && !ownRequest ? (
                      <ActionForm action={decideApprovalAction}>
                        <input type="hidden" name="id" value={a.id} />
                        <div className="gov-decide-form">
                          <label className="field gov-decide-note">
                            <span className="field-label">Note</span>
                            <input className="input" name="note" placeholder="Required when rejecting" />
                          </label>
                          <div className="gov-decide-buttons">
                            <Submit name="decision" value="approve" variant={i === 0 ? "primary" : "default"} disabled={overLimit || needsAdmin} pendingText="Recording…">
                              Approve
                            </Submit>
                            <Submit name="decision" value="reject" variant="danger" pendingText="Recording…">
                              Reject
                            </Submit>
                          </div>
                        </div>
                      </ActionForm>
                    ) : null}
                  </div>
                ) : (
                  <p className="gov-decided">
                    {a.status === "approved" ? "Approved" : a.status === "rejected" ? "Rejected" : "Closed"} by {a.decided_by_name ?? "an unknown person"} {a.decided_at ? `on ${fmtDateTime(a.decided_at)}` : ""}
                    {a.decision_note ? `: ${a.decision_note}` : "."}
                  </p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
