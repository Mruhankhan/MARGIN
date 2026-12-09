import "@/styles/screens/sourcing.css";
import { recordTitle } from "@/server/services/titles";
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

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: `Compare: ${await recordTitle("event", (await params).id, "Proposal comparison")}` };
}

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
      {pendingAward ? (
        <div className="mb-4">
          <Notice tone="warn" title="Award waiting for approval">
            {pendingAward.title}. <Link className="link" href="/app/approvals">Open the Approval Center</Link>.
          </Notice>
        </div>
      ) : null}
      <div className="mb-4">
        <Notice tone="info" title="Summary from the Proposal Analysis Agent">
          {cmp.summary}
        </Notice>
      </div>

      {rows.length === 0 ? (
        <Panel>
          <Empty title="No proposals recorded" action={<Link className="btn" href={`/app/sourcing/${e.id}`}>Open the sourcing event</Link>}>
            Record supplier proposals on the sourcing event and they will be compared here.
          </Empty>
        </Panel>
      ) : (
        <>
          <Panel title="Side by side" note={`Scoring weights: ${weightText}. Missing values lower the score; they are never filled in.`} flush>
            <div className="table-wrap">
              <table className="table src-compare">
                <thead>
                  <tr>
                    <th />
                    {rows.map((q) => (
                      <th key={q.id}>
                        <div className="src-compare-head">
                          <Link className="link-quiet" href={`/app/suppliers/${q.supplierId}`}>
                            {q.supplierName}
                          </Link>
                          {q.rank === 1 ? <Badge tone="brand">Ranked first</Badge> : null}
                          {cmp.flags[q.supplierId]?.length ? (
                            <Badge tone="bad" title="The proposal text contained suspicious content. Check it before relying on this proposal.">
                              Flagged: {cmp.flags[q.supplierId].join(", ").replace(/_/g, " ")}
                            </Badge>
                          ) : null}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="src-compare-total">
                    <td>Landed cost</td>
                    {rows.map((q) => (
                      <td key={q.id} className="tnum strong">
                        {q.landedCost != null ? usd(q.landedCost) : <span className="muted">Incomplete</span>}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Per unit, landed</td>
                    {rows.map((q) => (
                      <td key={q.id} className="tnum">
                        {q.landedUnitCost != null ? usd(q.landedUnitCost, { cents: true }) : <span className="muted">Incomplete</span>}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Quoted unit price</td>
                    {rows.map((q) => (
                      <td key={q.id} className="tnum">
                        {q.unitPrice != null ? usd(q.unitPrice, { cents: true }) : <span className="muted">Missing</span>}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Shipping</td>
                    {rows.map((q) => (
                      <td key={q.id} className="tnum">
                        {q.shipping != null ? usd(q.shipping) : <span className="muted">Missing</span>}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Delivery</td>
                    {rows.map((q) => (
                      <td key={q.id}>{q.deliveryDays != null ? `${q.deliveryDays} days` : <span className="muted">Missing</span>}</td>
                    ))}
                  </tr>
                  <tr>
                    <td>Payment terms</td>
                    {rows.map((q) => (
                      <td key={q.id}>{q.paymentTerms ?? <span className="muted">Missing</span>}</td>
                    ))}
                  </tr>
                  <tr>
                    <td>Minimum order</td>
                    {rows.map((q) => (
                      <td key={q.id}>{q.moq != null ? num(q.moq) : <span className="muted">Not stated</span>}</td>
                    ))}
                  </tr>
                  <tr>
                    <td>Warranty</td>
                    {rows.map((q) => (
                      <td key={q.id}>{q.warrantyMonths != null ? `${q.warrantyMonths} months` : <span className="muted">Missing</span>}</td>
                    ))}
                  </tr>
                  <tr>
                    <td>Certifications</td>
                    {rows.map((q) => (
                      <td key={q.id} className="small">
                        {q.certifications.join(", ") || <span className="muted">None stated</span>}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Supplier risk</td>
                    {rows.map((q) => (
                      <td key={q.id}>
                        <RiskBadge risk={q.supplierRisk} />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Score</td>
                    {rows.map((q) => (
                      <td key={q.id} className="tnum strong">
                        {q.score != null ? Math.round(q.score) : <span className="muted">Not scored</span>}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Strengths</td>
                    {rows.map((q) => (
                      <td key={q.id} className="small">
                        {q.strengths.length ? (
                          <ul className="list-plain src-tight-list">
                            {q.strengths.map((s) => (
                              <li key={s} className="pos">
                                {s}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="muted">None</span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Issues</td>
                    {rows.map((q) => (
                      <td key={q.id} className="small">
                        {q.issues.length || q.missing.length ? (
                          <ul className="list-plain src-tight-list">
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
                      <td>Decision</td>
                      {rows.map((q) => (
                        <td key={q.id}>
                          <ActionForm action={requestAwardAction}>
                            <input type="hidden" name="eventId" value={e.id} />
                            <input type="hidden" name="supplierId" value={q.supplierId} />
                            {q.rank !== 1 || cmp.flags[q.supplierId]?.length ? (
                              <textarea
                                className="textarea src-award-note"
                                name="note"
                                aria-label={`Reason for choosing ${q.supplierName}`}
                                placeholder={cmp.flags[q.supplierId]?.length ? "This proposal was flagged. Why do you trust it?" : "Why not the top-ranked proposal?"}
                              />
                            ) : (
                              <input type="hidden" name="note" value="" />
                            )}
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
          <p className="src-foot-note">Requesting an award creates an approval. Nothing is committed to a supplier until a person with authority approves it.</p>
        </>
      )}
    </>
  );
}
