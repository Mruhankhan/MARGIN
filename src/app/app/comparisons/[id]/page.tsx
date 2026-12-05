import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { getEvent, compareEvent } from "@/server/services/procurement";
import { db } from "@/server/db/client";
import { can } from "@/server/services/context";
import { COMPARISON_WEIGHTS } from "@/server/domain/comparison";
import { usd, num } from "@/shared/money";
import { PageHeader, Panel, Notice, Badge, RiskBadge, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { HBars } from "@/components/client/charts";
import { loadOr404 } from "@/components/server/load";
import { requestAwardAction } from "../../actions/procurement";

export default async function ComparisonPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { event: e, request: r } = await loadOr404(() => getEvent(ctx, id));
  const cmp = await compareEvent(ctx, id);
  const rows = [...cmp.rows].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  const pendingAward = await db().get<{ title: string }>("SELECT title FROM approvals WHERE org_id = ? AND entity_id = ? AND kind = 'award' AND status = 'pending'", [ctx.orgId, id]);
  const canAward = can(ctx, "sourcing.manage") && !pendingAward && !["awarded", "cancelled"].includes(e.status);
  const costRows = rows.filter((x) => x.landedCost != null).map((x) => ({ label: x.supplierName, value: x.landedCost! }));
  const weightText = Object.entries(COMPARISON_WEIGHTS)
    .map(([k, v]) => `${k} ${Math.round(v * 100)}%`)
    .join(", ");

  return (
    <>
      <PageHeader
        title={`Compare proposals: ${e.title}`}
        crumbs={[
          { href: "/app/comparisons", label: "Proposal Comparison" },
          { href: `/app/sourcing/${e.id}`, label: e.reference },
        ]}
        sub={`${rows.length} proposals for ${num(cmp.quantity)} ${r.unit}. Landed cost includes unit price, shipping, taxes and fees for the full quantity.`}
      />
      <div className="mb-4">
        <Notice tone="info" title="Summary from the Proposal Analysis Agent">
          {cmp.summary}
        </Notice>
      </div>
      {pendingAward ? (
        <div className="mb-4">
          <Notice tone="warn" title="Award waiting for approval">
            {pendingAward.title}. <Link className="link" href="/app/approvals">Open the Approval Center</Link>.
          </Notice>
        </div>
      ) : null}

      {rows.length === 0 ? (
        <Panel>
          <Empty title="No proposals recorded" />
        </Panel>
      ) : (
        <>
          <Panel title="Side by side" note={`Scoring weights: ${weightText}. Missing values lower the score; they are never filled in.`} flush>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th />
                    {rows.map((q) => (
                      <th key={q.id}>
                        <div className="row wrap" style={{ gap: 6 }}>
                          <Link className="link-quiet" href={`/app/suppliers/${q.supplierId}`}>
                            {q.supplierName}
                          </Link>
                          {q.rank === 1 ? <Badge tone="brand">Ranked first</Badge> : null}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="ink2">Landed cost</td>
                    {rows.map((q) => (
                      <td key={q.id} className="tnum strong">
                        {q.landedCost != null ? usd(q.landedCost) : <span className="muted">Incomplete</span>}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Per unit, landed</td>
                    {rows.map((q) => (
                      <td key={q.id} className="tnum">
                        {usd(q.landedUnitCost, { cents: true })}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Quoted unit price</td>
                    {rows.map((q) => (
                      <td key={q.id} className="tnum">
                        {usd(q.unitPrice, { cents: true })}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Shipping</td>
                    {rows.map((q) => (
                      <td key={q.id} className="tnum">
                        {q.shipping != null ? usd(q.shipping) : <span className="muted">Missing</span>}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Delivery</td>
                    {rows.map((q) => (
                      <td key={q.id}>{q.deliveryDays != null ? `${q.deliveryDays} days` : <span className="muted">Missing</span>}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Payment terms</td>
                    {rows.map((q) => (
                      <td key={q.id}>{q.paymentTerms ?? <span className="muted">Missing</span>}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Minimum order</td>
                    {rows.map((q) => (
                      <td key={q.id}>{q.moq != null ? num(q.moq) : "—"}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Warranty</td>
                    {rows.map((q) => (
                      <td key={q.id}>{q.warrantyMonths != null ? `${q.warrantyMonths} months` : <span className="muted">Missing</span>}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Certifications</td>
                    {rows.map((q) => (
                      <td key={q.id} className="small">
                        {q.certifications.join(", ") || <span className="muted">None stated</span>}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Supplier risk</td>
                    {rows.map((q) => (
                      <td key={q.id}>
                        <RiskBadge risk={q.supplierRisk} />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Score</td>
                    {rows.map((q) => (
                      <td key={q.id} className="tnum strong">
                        {q.score != null ? Math.round(q.score) : "—"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Strengths</td>
                    {rows.map((q) => (
                      <td key={q.id} className="small">
                        {q.strengths.length ? (
                          <ul className="list-plain" style={{ display: "grid", gap: 4 }}>
                            {q.strengths.map((s) => (
                              <li key={s} className="pos">
                                {s}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="ink2">Issues</td>
                    {rows.map((q) => (
                      <td key={q.id} className="small">
                        {q.issues.length || q.missing.length ? (
                          <ul className="list-plain" style={{ display: "grid", gap: 4 }}>
                            {q.issues.map((s) => (
                              <li key={s} className="neg">
                                {s}
                              </li>
                            ))}
                            {q.missing.length ? <li className="muted">Missing: {q.missing.join(", ")}</li> : null}
                          </ul>
                        ) : (
                          <span className="muted">None</span>
                        )}
                      </td>
                    ))}
                  </tr>
                  {canAward ? (
                    <tr>
                      <td className="ink2">Decision</td>
                      {rows.map((q) => (
                        <td key={q.id}>
                          <ActionForm action={requestAwardAction}>
                            <input type="hidden" name="eventId" value={e.id} />
                            <input type="hidden" name="supplierId" value={q.supplierId} />
                            {q.rank !== 1 ? <textarea className="textarea" name="note" style={{ minHeight: 56 }} aria-label={`Reason for choosing ${q.supplierName}`} placeholder="Why not the top-ranked proposal?" /> : <input type="hidden" name="note" value="" />}
                            <div className="mt-2">
                              <Submit variant={q.rank === 1 ? "primary" : "default"} size="sm">
                                Request award
                              </Submit>
                            </div>
                          </ActionForm>
                        </td>
                      ))}
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Panel>
          {costRows.length > 1 ? (
            <Panel title="Landed cost" note="Full quantity, including shipping, taxes and fees" className="mt-4">
              <HBars data={costRows} title="Landed cost by supplier" />
            </Panel>
          ) : null}
          <p className="xs muted mt-3">Requesting an award creates an approval. Nothing is committed to a supplier until a person with authority approves it.</p>
        </>
      )}
    </>
  );
}
