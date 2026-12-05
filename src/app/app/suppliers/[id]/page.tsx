import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { getSupplier } from "@/server/services/suppliers";
import { can } from "@/server/services/context";
import { usd, pct, num } from "@/shared/money";
import { fmtDate, relative } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, RiskBadge, Provenance, Dl, Empty, Tabs, Notice, Badge, Meter, statusLabel } from "@/components/ui";
import { ActionForm, Submit, Reveal } from "@/components/client/action-form";
import { Sparkline } from "@/components/client/charts";
import { loadOr404 } from "@/components/server/load";
import {
  setSupplierStatusAction,
  setSupplierRiskAction,
  addSupplierNoteAction,
  updatePaymentDetailsAction,
  verifyPaymentDetailsAction,
  verifyCertificationAction,
} from "../../actions/suppliers";

export default async function SupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { tab = "overview" } = await searchParams;
  const d = loadOr404(() => getSupplier(ctx, id));
  const s = d.supplier;
  const manage = can(ctx, "suppliers.manage");
  const base = `/app/suppliers/${id}`;
  const spend = d.orders.filter((o) => Date.now() - new Date(o.ordered_on).getTime() < 365 * 86_400_000).reduce((a, o) => a + o.total, 0);
  const recentPerf = d.performance.slice(-3);
  const onTime = recentPerf.length ? recentPerf.reduce((a, p) => a + p.on_time_rate, 0) / recentPerf.length : null;

  return (
    <>
      <PageHeader
        title={s.name}
        crumbs={[{ href: "/app/suppliers", label: "Suppliers" }]}
        sub={
          <span className="row wrap" style={{ gap: 8 }}>
            <StatusBadge status={s.status} />
            <RiskBadge risk={s.risk} />
            {s.payment_hold ? <Badge tone="bad">Payment hold</Badge> : null}
            <span className="ink2">
              {[s.city, s.country].filter(Boolean).join(", ")}
              {s.website ? (
                <>
                  {", "}
                  <a className="link" href={s.website} rel="noopener noreferrer nofollow" target="_blank">
                    {s.website.replace(/^https?:\/\//, "")}
                  </a>
                </>
              ) : null}
            </span>
          </span>
        }
        actions={
          can(ctx, "negotiations.manage") ? (
            <Link className="btn" href={`/app/negotiations/new?supplier=${s.id}`}>
              Start negotiation
            </Link>
          ) : null
        }
      />
      {s.payment_hold ? (
        <div className="mb-4">
          <Notice tone="bad" title="Payment details changed recently">
            Payments and new commitments to this supplier are blocked until a second person verifies the change by phone, using a number already on file. Do not use contact details from the request itself.
          </Notice>
        </div>
      ) : null}
      {s.is_demo ? <p className="xs mb-4" style={{ color: "var(--copper)" }}>Fictional supplier in the demonstration workspace.</p> : null}

      <Tabs
        current={`${base}?tab=${tab}`}
        items={[
          { href: `${base}?tab=overview`, label: "Overview" },
          { href: `${base}?tab=history`, label: "Relationship history", count: d.events.length },
          { href: `${base}?tab=orders`, label: "Orders and deliveries", count: d.orders.length },
          { href: `${base}?tab=commercial`, label: "Quotes, negotiations, contracts", count: d.quotations.length + d.negotiations.length + d.contracts.length },
        ]}
      />

      <div className="grid-main-aside">
        <div className="stack">
          {tab === "overview" ? (
            <>
              <Panel
                title="Evaluation"
                note={d.score.total != null ? `Based on ${Math.round(d.score.coverage * 100)}% of weighted factors. Missing factors are excluded, not guessed.` : "Not enough facts to score this supplier."}
                actions={d.score.total != null ? <span className="price-big">{Math.round(d.score.total)}</span> : null}
              >
                {d.score.lowConfidence ? (
                  <div className="mb-4">
                    <Notice tone="warn">This score rests on thin or unverified data. Treat it as a lead, not a judgment.</Notice>
                  </div>
                ) : null}
                <table className="table">
                  <thead>
                    <tr>
                      <th>Factor</th>
                      <th className="r">Weight</th>
                      <th>Value</th>
                      <th>Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.score.factors.map((f) => (
                      <tr key={f.factor}>
                        <td>{f.label}</td>
                        <td className="r">{f.weight}</td>
                        <td style={{ minWidth: 120 }}>
                          {f.value != null ? (
                            <div className="row">
                              <span className="tnum" style={{ width: 26 }}>
                                {Math.round(f.value)}
                              </span>
                              <div style={{ flex: 1 }}>
                                <Meter value={f.value / 100} label={f.label} />
                              </div>
                            </div>
                          ) : (
                            <span className="muted">No data</span>
                          )}
                        </td>
                        <td>
                          <Provenance p={f.provenance} source={f.source} />
                          {f.source ? <div className="xs muted">{f.source}</div> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
              <Panel title="Certifications" flush>
                {d.certifications.length ? (
                  <ul className="list-plain list-rows">
                    {d.certifications.map((c) => (
                      <li key={c.id} className="row-between">
                        <div>
                          <div className="strong">{c.name}</div>
                          <div className="small ink2">
                            {c.expires_on ? `Expires ${fmtDate(c.expires_on)}. ` : ""}
                            {c.source}
                          </div>
                        </div>
                        <div className="row">
                          <Provenance p={c.provenance} />
                          {manage && c.provenance !== "verified" ? (
                            <ActionForm action={verifyCertificationAction} inline showMessage={false}>
                              <input type="hidden" name="certId" value={c.id} />
                              <Submit size="sm" variant="default">
                                Mark verified
                              </Submit>
                            </ActionForm>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="No certifications on file" />
                )}
              </Panel>
              <Panel title="Products and list prices" flush>
                {d.products.length ? (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Category</th>
                        <th className="r">List price</th>
                        <th>Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.products.map((p) => (
                        <tr key={p.id}>
                          <td>{p.name}</td>
                          <td className="ink2">{p.category}</td>
                          <td className="r">
                            {usd(p.list_price, { cents: true })} / {p.unit}
                          </td>
                          <td>
                            <Provenance p={p.provenance} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <Empty title="No products recorded" />
                )}
              </Panel>
            </>
          ) : null}

          {tab === "history" ? (
            <Panel title="Relationship history" note="Everything that has happened with this supplier, newest first">
              {d.events.length ? (
                <ul className="timeline">
                  {d.events.map((e) => (
                    <li key={e.id} data-kind={e.kind === "risk" || e.kind === "pattern" ? "warn" : e.actor.includes("Agent") ? "agent" : undefined}>
                      <div className="timeline-title">
                        {e.entity_type && e.entity_id ? (
                          <Link className="link-quiet strong" href={`/app/${e.entity_type === "negotiation" ? "negotiations" : e.entity_type === "contract" ? "contracts" : "sourcing"}/${e.entity_id}`}>
                            {e.title}
                          </Link>
                        ) : (
                          <span className="strong">{e.title}</span>
                        )}
                      </div>
                      {e.detail ? <div className="small ink2">{e.detail}</div> : null}
                      <div className="timeline-meta">
                        {e.actor}, {fmtDate(e.occurred_at)}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="No history yet" />
              )}
            </Panel>
          ) : null}

          {tab === "orders" ? (
            <>
              <Panel title="Delivery performance" note="Monthly on-time rate and defect rate">
                {d.performance.length ? (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Period</th>
                        <th className="r">Orders</th>
                        <th className="r">On time</th>
                        <th className="r">Defects</th>
                        <th className="r">Response time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...d.performance].reverse().map((p) => (
                        <tr key={p.period}>
                          <td>{p.period}</td>
                          <td className="r">{p.orders}</td>
                          <td className="r">{pct(p.on_time_rate, 0)}</td>
                          <td className="r">{pct(p.defect_rate, 1)}</td>
                          <td className="r">{p.responsiveness_hours != null ? `${p.responsiveness_hours} h` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <Empty title="No delivery records" />
                )}
              </Panel>
              <Panel title="Purchase orders" flush>
                {d.orders.length ? (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>PO</th>
                        <th>Item</th>
                        <th className="r">Quantity</th>
                        <th className="r">Unit price</th>
                        <th className="r">Total</th>
                        <th>Ordered</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.orders.map((o) => (
                        <tr key={o.id}>
                          <td className="cell-main">{o.po_number}</td>
                          <td>
                            {o.item}
                            <div className="cell-sub">{o.department}</div>
                          </td>
                          <td className="r">{num(o.quantity)}</td>
                          <td className="r">{usd(o.unit_price, { cents: true })}</td>
                          <td className="r">{usd(o.total)}</td>
                          <td>{fmtDate(o.ordered_on)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <Empty title="No purchase orders" />
                )}
              </Panel>
            </>
          ) : null}

          {tab === "commercial" ? (
            <>
              <Panel title="Quotations" flush>
                {d.quotations.length ? (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Sourcing event</th>
                        <th className="r">Unit price</th>
                        <th>Terms</th>
                        <th className="r">Delivery</th>
                        <th>Received</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.quotations.map((q) => (
                        <tr key={q.id}>
                          <td>
                            <Link className="link-quiet cell-main" href={`/app/sourcing/${q.event_id}`}>
                              {q.event_title}
                            </Link>
                          </td>
                          <td className="r">{usd(q.unit_price, { cents: true })}</td>
                          <td>{q.payment_terms ?? "—"}</td>
                          <td className="r">{q.delivery_days != null ? `${q.delivery_days} days` : "—"}</td>
                          <td>{fmtDate(q.received_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <Empty title="No quotations" />
                )}
              </Panel>
              <Panel title="Negotiations" flush>
                {d.negotiations.length ? (
                  <ul className="list-plain list-rows">
                    {d.negotiations.map((n) => (
                      <li key={n.id} className="row-between">
                        <div>
                          <Link className="strong link-quiet" href={`/app/negotiations/${n.id}`}>
                            {n.reference}
                          </Link>
                          <div className="small ink2">{n.objective}</div>
                        </div>
                        <StatusBadge status={n.status} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="No negotiations" />
                )}
              </Panel>
              <Panel title="Contracts" flush>
                {d.contracts.length ? (
                  <ul className="list-plain list-rows">
                    {d.contracts.map((c) => (
                      <li key={c.id} className="row-between">
                        <div>
                          <Link className="strong link-quiet" href={`/app/contracts/${c.id}`}>
                            {c.reference}: {c.title}
                          </Link>
                          <div className="small ink2">
                            Ends {fmtDate(c.end_date)}
                            {c.value ? `, ${usd(c.value)}` : ""}
                          </div>
                        </div>
                        <StatusBadge status={c.status} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="No contracts" />
                )}
              </Panel>
            </>
          ) : null}
        </div>

        <div className="stack">
          <Panel title="At a glance">
            <Dl
              items={[
                ["Spend, 12 months", usd(spend)],
                [
                  "On time, last 3 periods",
                  <span key="ot" className="row">
                    {pct(onTime, 0)} <Sparkline values={d.performance.map((p) => p.on_time_rate)} label="On-time rate trend" min={0.6} max={1} />
                  </span>,
                ],
                ["Lead time", s.lead_time_days != null ? `${s.lead_time_days} days` : "—"],
                ["Minimum order", s.min_order_qty != null ? num(s.min_order_qty) : "—"],
                ["Categories", s.categoryList.join(", ")],
                ["Supplier since", fmtDate(s.created_at)],
              ]}
            />
            {s.description ? <p className="small ink2 mt-3">{s.description}</p> : null}
          </Panel>
          <Panel title="Contacts" flush>
            {d.contacts.length ? (
              <ul className="list-plain list-rows">
                {d.contacts.map((c) => (
                  <li key={c.id}>
                    <div className="row-between">
                      <span className="strong">{c.name}</span>
                      {c.verified ? <Provenance p="verified" /> : <Badge tone="warn">Unverified</Badge>}
                    </div>
                    <div className="small ink2">
                      {c.role}
                      {c.email ? `, ${c.email}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No contacts" />
            )}
          </Panel>
          {manage ? (
            <Panel title="Classification">
              <ActionForm action={setSupplierStatusAction}>
                <input type="hidden" name="id" value={s.id} />
                <label className="field">
                  <span className="field-label">Status</span>
                  <div className="row">
                    <select className="select" name="status" defaultValue={s.status}>
                      {["prospect", "qualified", "approved", "preferred", "suspended"].map((v) => (
                        <option key={v} value={v}>
                          {statusLabel(v)}
                        </option>
                      ))}
                    </select>
                    <Submit variant="default">Save</Submit>
                  </div>
                </label>
              </ActionForm>
              <ActionForm action={setSupplierRiskAction} className="mt-3">
                <input type="hidden" name="id" value={s.id} />
                <label className="field">
                  <span className="field-label">Risk</span>
                  <div className="row">
                    <select className="select" name="risk" defaultValue={s.risk}>
                      {["low", "medium", "high", "unassessed"].map((v) => (
                        <option key={v} value={v}>
                          {statusLabel(v)}
                        </option>
                      ))}
                    </select>
                    <Submit variant="default">Save</Submit>
                  </div>
                </label>
              </ActionForm>
            </Panel>
          ) : null}
          <Panel title="Payment details" note={s.payment_details_changed_at ? `Last changed ${relative(s.payment_details_changed_at)}` : "Only a fingerprint is stored; full bank details stay in your payment system."}>
            {s.payment_hold && can(ctx, "suppliers.payment_details") ? (
              <ActionForm action={verifyPaymentDetailsAction} confirm="Confirm you verified the new bank details by phone using a number already on file.">
                <input type="hidden" name="id" value={s.id} />
                <p className="small mb-4">Verify only after calling the supplier on a number from your records. The person who changed the details cannot verify them.</p>
                <Submit>I verified the change</Submit>
              </ActionForm>
            ) : null}
            {manage ? (
              <div className={s.payment_hold ? "mt-4" : undefined}>
                <Reveal label="Update payment details" size="sm">
                  <ActionForm action={updatePaymentDetailsAction} resetOnSuccess>
                    <input type="hidden" name="id" value={s.id} />
                    <div style={{ display: "grid", gap: 10 }}>
                      <label className="field">
                        <span className="field-label">Bank name</span>
                        <input className="input" name="bankName" required autoComplete="off" />
                      </label>
                      <label className="field">
                        <span className="field-label">Account number</span>
                        <input className="input" name="accountNumber" required autoComplete="off" inputMode="numeric" />
                      </label>
                      <label className="field">
                        <span className="field-label">Routing number</span>
                        <input className="input" name="routing" required autoComplete="off" inputMode="numeric" />
                      </label>
                      <p className="xs muted">A change places this supplier on payment hold until someone else verifies it.</p>
                      <Submit variant="default">Save details</Submit>
                    </div>
                  </ActionForm>
                </Reveal>
              </div>
            ) : null}
          </Panel>
          {manage ? (
            <Panel title="Add a note">
              <ActionForm action={addSupplierNoteAction} resetOnSuccess>
                <input type="hidden" name="id" value={s.id} />
                <textarea className="textarea" name="note" aria-label="Note" placeholder="Call summary, quality issue, commitment made" required minLength={2} />
                <div className="mt-2">
                  <Submit variant="default">Add to history</Submit>
                </div>
              </ActionForm>
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}
