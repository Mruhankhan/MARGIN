import "@/styles/screens/intel.css";
import { recordTitle } from "@/server/services/titles";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { getContract } from "@/server/services/contracts";
import { can } from "@/server/services/context";
import { usd } from "@/shared/money";
import { fmtDate, daysBetween, relative } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Badge, Notice, Dl, Empty, Tabs } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { loadOr404 } from "@/components/server/load";
import { CLAUSE_TYPES } from "@/server/domain/contracts";
import { reviewClauseAction, requestExecutionAction } from "../../actions/other";

const TYPE_LABEL: Record<string, string> = CLAUSE_TYPES;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: await recordTitle("contract", (await params).id, "Contract") };
}

export default async function ContractPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { view = "clauses" } = await searchParams;
  const d = await loadOr404(() => getContract(ctx, id));
  const c = d.contract;
  const manage = can(ctx, "contracts.manage");
  const violations = d.clauses.filter((cl) => cl.policy_violation && !["resolved", "accepted"].includes(cl.review_status));
  const flagged = d.clauses.filter((cl) => ["medium", "high"].includes(cl.severity));
  const left = c.end_date ? daysBetween(new Date(), c.end_date) : null;
  const base = `/app/contracts/${id}`;
  const shown = view === "issues" ? flagged : d.clauses;

  return (
    <>
      <PageHeader
        title={c.title}
        crumbs={[{ href: "/app/contracts", label: "Contract Intelligence" }]}
        sub={
          <span className="row wrap">
            <span>
              {c.reference}
              {c.supplier_name ? `, ${c.supplier_name}` : ""}
            </span>
            <StatusBadge status={c.status} />
            {c.execution_status !== "not_requested" ? <StatusBadge status={c.execution_status === "executed" ? "executed" : c.execution_status} prefix={c.execution_status === "executed" ? undefined : "Execution"} /> : null}
          </span>
        }
        actions={
          manage && ["in_review", "draft"].includes(c.status) ? (
            <ActionForm action={requestExecutionAction} inline>
              <input type="hidden" name="id" value={c.id} />
              <Submit disabled={violations.length > 0} title={violations.length ? "Resolve policy violations first" : undefined}>
                Request execution
              </Submit>
            </ActionForm>
          ) : null
        }
      />
      {d.securityFlags.length ? (
        <div className="mb-4">
          <Notice tone="bad" title="This document contains text addressed to an AI system">
            {d.securityFlags.map((f) => f.message).join(" ")} The text was treated as contract content only. It did not change any policy or permission.
          </Notice>
        </div>
      ) : null}
      {violations.length ? (
        <div className="mb-4">
          <Notice tone="warn" title={`${violations.length} clause${violations.length > 1 ? "s" : ""} conflict with company policy`}>
            Execution is blocked until each one is resolved with the supplier. Accepting a policy-violating clause is not possible here; it needs a revised contract.
          </Notice>
        </div>
      ) : null}

      <div className="grid-main-aside">
        <div className="int-col">
          <Tabs
            current={`${base}?view=${view}`}
            items={[
              { href: `${base}?view=clauses`, label: "All clauses", count: d.clauses.length },
              { href: `${base}?view=issues`, label: "Needs attention", count: flagged.length },
              { href: `${base}?view=text`, label: "Full text" },
            ]}
          />
          {view === "text" ? (
            <div className="pre int-full-text">
              {c.body}
            </div>
          ) : (
            <Panel flush>
              {shown.length === 0 ? (
                <Empty title="No clauses need attention" />
              ) : (
                shown.map((cl) => (
                  <div key={cl.id} className="clause" data-sev={cl.severity}>
                    <div>
                      <div className="clause-ref">{cl.section_ref}</div>
                      <div className="xs muted">{TYPE_LABEL[cl.clause_type] ?? cl.clause_type}</div>
                    </div>
                    <div className="clause-orig">{cl.original_text}</div>
                    <div>
                      <div className="row wrap">
                        {cl.severity !== "info" ? <Badge tone={cl.severity === "high" ? "bad" : cl.severity === "medium" ? "warn" : "neutral"}>{cl.severity === "high" ? "High risk" : cl.severity === "medium" ? "Medium risk" : "Low risk"}</Badge> : null}
                        {cl.policy_violation ? <Badge tone="bad">Violates policy</Badge> : null}
                        <StatusBadge status={cl.review_status} />
                      </div>
                      <p className="small mt-2">{cl.plain_language}</p>
                      {cl.concern ? <p className="small mt-2 neg">{cl.concern}</p> : null}
                      {cl.policy_violation ? <p className="small mt-1 ink2">{cl.policy_violation}</p> : null}
                      {cl.suggested_revision ? (
                        <div className="clause-rev">
                          <div className="xs strong">Suggested revision</div>
                          {cl.suggested_revision}
                        </div>
                      ) : null}
                      {cl.reviewed_by_name ? <div className="xs muted mt-2">Reviewed by {cl.reviewed_by_name}{cl.reviewed_at ? ` ${relative(cl.reviewed_at)}` : ""}</div> : null}
                      {manage && cl.severity !== "info" ? (
                        <ActionForm action={reviewClauseAction} inline className="mt-2">
                          <input type="hidden" name="clauseId" value={cl.id} />
                          {!cl.policy_violation ? (
                            <Submit size="sm" variant="default" name="status" value="accepted">
                              Accept as written
                            </Submit>
                          ) : null}
                          <Submit size="sm" variant="default" name="status" value="resolved">
                            Supplier agreed to revision
                          </Submit>
                          <Submit size="sm" variant="ghost" name="status" value="flagged">
                            Flag for legal
                          </Submit>
                        </ActionForm>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </Panel>
          )}
        </div>
        <div className="stack">
          <Panel title="Key terms" note="Extracted from the text; check against the signed copy">
            <Dl
              items={[
                ["Parties", d.parties.length ? d.parties.join("; ") : "Not found"],
                ["Starts", c.start_date ? fmtDate(c.start_date) : "Not found"],
                ["Ends", c.end_date ? `${fmtDate(c.end_date)}${left != null && left >= 0 ? `, in ${left} days` : ""}` : "Not found"],
                ["Renewal", c.auto_renewal == null ? "Not stated" : c.auto_renewal ? "Renews automatically" : "No automatic renewal"],
                ["Notice period", c.renewal_notice_days ? `${c.renewal_notice_days} days` : "Not stated"],
                ["Notice deadline", d.noticeDeadline ? <strong key="nd" className="int-notice-date">{fmtDate(d.noticeDeadline)}</strong> : "None"],
                ["Payment terms", c.payment_terms ?? "Not found"],
                ["Value", c.value == null ? "Not stated" : usd(c.value)],
                [
                  "Source file",
                  c.document_id ? (
                    <a key="file" className="link" href={`/app/documents/${c.document_id}`}>
                      {c.file_name ?? "Download"}
                    </a>
                  ) : (
                    c.file_name ?? "Entered directly"
                  ),
                ],
              ]}
            />
          </Panel>
          {d.missing.length ? (
            <Panel title="Not found in the document">
              <ul className="int-missing">
                {d.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </Panel>
          ) : null}
          <Panel title="Milestones" flush>
            {d.milestones.length ? (
              <ul className="list-plain list-rows int-dated">
                {d.milestones.map((m) => (
                  <li key={m.id}>
                    <span className="int-date">{fmtDate(m.due_date)}</span>
                    <span className="int-dated-title">{m.title}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No milestones">The end date and notice deadline are added here when the document states them.</Empty>
            )}
          </Panel>
          <Panel title="Approvals" flush>
            {d.approvals.length ? (
              <ul className="list-plain list-rows">
                {d.approvals.map((a) => (
                  <li key={a.id} className="row-between">
                    <Link className="small link-quiet" href={`/app/approvals#${a.id}`}>
                      {a.title}
                    </Link>
                    <StatusBadge status={a.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No approvals yet" />
            )}
          </Panel>
          <p className="int-aside-note">E-signature is not connected. After execution is authorized, sign outside Margin and record the signed copy.</p>
        </div>
      </div>
    </>
  );
}
