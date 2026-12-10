import "@/styles/screens/suppliers.css";
import { recordTitle } from "@/server/services/titles";
import { FileInput } from "@/components/client/file-input";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { getSupplier } from "@/server/services/suppliers";
import { listDocuments } from "@/server/services/documents";
import { listInbound } from "@/server/services/mail";
import { can } from "@/server/services/context";
import { usd, pct, num } from "@/shared/money";
import { fmtDate, relative, latestToday } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, RiskBadge, Provenance, Dl, Empty, Tabs, Notice, Badge, Meter, Metrics, Metric, statusLabel } from "@/components/ui";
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
  updateSupplierAction,
  setSupplierArchivedAction,
  addContactAction,
  updateContactAction,
  removeContactAction,
  setContactVerifiedAction,
  uploadSupplierDocumentAction,
  deleteSupplierDocumentAction,
} from "../../actions/suppliers";
import { dismissInboundAction } from "../../actions/negotiations";
import { recordDeliveryAction, requestPurchaseOrderAction } from "../../actions/procurement";
import { fmtDateTime } from "@/shared/dates";
import { DateInput } from "@/components/client/date-input";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: await recordTitle("supplier", (await params).id, "Supplier") };
}

export default async function SupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { tab = "overview" } = await searchParams;
  const d = await loadOr404(() => getSupplier(ctx, id));
  const s = d.supplier;
  const manage = can(ctx, "suppliers.manage");
  const [documents, inbound] = await Promise.all([listDocuments(ctx, "supplier", id), listInbound(ctx, { supplierId: id, status: "new" })]);
  const unlinkedEmail = inbound.filter((e) => !e.entity_id);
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
          <span className="sup-head-meta">
            <StatusBadge status={s.status} />
            <RiskBadge risk={s.risk} />
            {s.payment_hold ? <Badge tone="bad">Payment hold</Badge> : null}
            <span className="ink2">
              {[s.city, s.country].filter(Boolean).join(", ")}
              {s.website ? (
                <>
                  {s.city || s.country ? ", " : null}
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
        <div className="sup-hold">
          <Notice tone="bad" title="Payment details changed recently">
            Payments and new commitments to this supplier are blocked until a second person verifies the change by phone, using a number already on file. Do not use contact details from the request itself.
            {can(ctx, "suppliers.payment_details") ? (
              <ActionForm action={verifyPaymentDetailsAction} confirm="Confirm you verified the new bank details by phone using a number already on file." className="sup-hold-form">
                <input type="hidden" name="id" value={s.id} />
                <p className="small">Verify only after calling the supplier on a number from your records. The person who changed the details cannot verify them.</p>
                <Submit>I verified the change</Submit>
              </ActionForm>
            ) : null}
          </Notice>
        </div>
      ) : null}

      {s.archived_at ? (
        <div className="sup-notice-gap">
          <Notice tone="warn" title={`Archived ${fmtDate(s.archived_at)}`}>
            This supplier is hidden from lists and can&apos;t be invited to new sourcing events. Its history, orders and contracts are kept.
          </Notice>
        </div>
      ) : null}
      {unlinkedEmail.length ? (
        <div className="sup-notice-gap">
          <Panel title="Email from this supplier" note="Not part of an open negotiation or RFQ. Review it here." flush>
            <ul className="list-plain list-rows">
              {unlinkedEmail.map((e) => (
                <li key={e.id}>
                  <div className="sup-mail-head">
                    <span className="strong">{e.subject || "(no subject)"}</span>
                    <span className="xs muted">
                      {e.from_address}, {fmtDateTime(e.received_at)}
                    </span>
                  </div>
                  <div className="sup-mail-body">{e.body}</div>
                  <div className="sup-mail-actions">
                    {e.sender_verified ? null : <Badge tone="bad">Unverified sender</Badge>}
                    {can(ctx, "negotiations.manage") ? (
                      <ActionForm action={dismissInboundAction} inline>
                        <input type="hidden" name="inboundId" value={e.id} />
                        <Submit size="sm" variant="ghost">Mark as reviewed</Submit>
                      </ActionForm>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      ) : null}

      <Metrics cols={4}>
        <Metric label="Spend, 12 months" value={<span className="tnum">{usd(spend)}</span>} />
        <Metric
          label="On time, last 3 periods"
          value={onTime != null ? <span className="tnum">{pct(onTime, 0)}</span> : "Not available"}
          foot={d.performance.length ? <Sparkline values={d.performance.map((p) => p.on_time_rate)} label="On-time rate trend" min={0.6} max={1} /> : null}
        />
        <Metric label="Lead time" value={s.lead_time_days != null ? <span className="tnum">{s.lead_time_days} days</span> : "Not set"} />
        <Metric label="Minimum order" value={s.min_order_qty != null ? <span className="tnum">{num(s.min_order_qty)}</span> : "Not set"} />
      </Metrics>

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
                actions={d.score.total != null ? <span className="sup-score">{Math.round(d.score.total)}</span> : null}
                flush
              >
                {d.score.lowConfidence ? (
                  <div className="sup-pad">
                    <Notice tone="warn">This score rests on thin or unverified data. Treat it as a lead, not a judgment.</Notice>
                  </div>
                ) : null}
                <div className="table-wrap">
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
                          <td className="r tnum">{f.weight}</td>
                          <td>
                            {f.value != null ? (
                              <div className="sup-factor">
                                <span className="sup-factor-num">{Math.round(f.value)}</span>
                                <Meter value={f.value / 100} label={f.label} />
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
                </div>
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
                  <Empty title="No certifications on file">Certifications appear here with their source and expiry date.</Empty>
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
                  <Empty title="No products recorded">Products this supplier offers appear here with their list price and source.</Empty>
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
                <Empty title="No history yet">Notes, orders, negotiations and agent actions with this supplier appear here, newest first.</Empty>
              )}
            </Panel>
          ) : null}

          {tab === "orders" ? (
            <>
              <Panel title="Delivery performance" note="Monthly on-time rate and defect rate" flush>
                {d.performance.length ? (
                  <div className="table-wrap">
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
                            <td className="r tnum">{p.orders}</td>
                            <td className="r tnum">{p.orders ? pct(p.on_time_rate, 0) : <span className="muted">No orders</span>}</td>
                            <td className="r tnum">{p.orders ? pct(p.defect_rate, 1) : <span className="muted">No orders</span>}</td>
                            <td className="r tnum">{p.responsiveness_hours != null ? `${p.responsiveness_hours} h` : <span className="muted">Not available</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty title="No delivery records">Monthly on-time and defect rates appear here once deliveries are recorded against this supplier&apos;s orders.</Empty>
                )}
              </Panel>
              <Panel title="Purchase orders" flush>
                {d.orders.length ? (
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>PO</th>
                          <th>Item</th>
                          <th className="r">Quantity</th>
                          <th className="r">Unit price</th>
                          <th className="r">Total</th>
                          <th>Ordered</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.orders.map((o) => (
                          <tr key={o.id}>
                            <td className="cell-main">
                              <Link href={`/app/orders/${o.id}`} className="link-quiet">
                                {o.po_number}
                              </Link>
                            </td>
                            <td>
                              {o.item}
                              <div className="cell-sub">{o.department}</div>
                            </td>
                            <td className="r tnum">{num(o.quantity)}</td>
                            <td className="r tnum">{usd(o.unit_price, { cents: true })}</td>
                            <td className="r tnum">{usd(o.total)}</td>
                            <td>{fmtDate(o.ordered_on)}</td>
                            <td>
                              <StatusBadge status={o.status} />
                              {can(ctx, "sourcing.manage") && ["issued", "acknowledged", "partially_delivered"].includes(o.status) ? (
                                <Reveal label="Record delivery" size="sm" variant="ghost">
                                  <ActionForm action={recordDeliveryAction} className="stack">
                                    <input type="hidden" name="poId" value={o.id} />
                                    <label className="field">
                                      <span className="field-label">Received on</span>
                                      <DateInput className="input" name="deliveredDate" required max={latestToday()} />
                                    </label>
                                    <label className="field">
                                      <span className="field-label">Quantity received</span>
                                      <input className="input" type="number" name="quantity" min="0.001" step="any" required />
                                    </label>
                                    <label className="field">
                                      <span className="field-label">Defective units</span>
                                      <input className="input" type="number" name="defects" min="0" step="any" defaultValue={0} />
                                    </label>
                                    <label className="field">
                                      <span className="field-label">Discrepancy note</span>
                                      <input className="input" name="note" maxLength={1000} placeholder="Required when units are defective" />
                                    </label>
                                    <div>
                                      <Submit size="sm" variant="default">Save delivery</Submit>
                                    </div>
                                  </ActionForm>
                                </Reveal>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty title="No purchase orders">Orders you raise with this supplier appear here once approved.</Empty>
                )}
                {can(ctx, "sourcing.manage") && !s.archived_at ? (
                  <div className="sup-panel-foot">
                    <Reveal label="Raise a purchase order" size="sm">
                      <ActionForm action={requestPurchaseOrderAction} className="stack">
                        <input type="hidden" name="supplierId" value={s.id} />
                        <label className="field">
                          <span className="field-label">Item</span>
                          <input className="input" name="item" required minLength={2} maxLength={200} />
                        </label>
                        <div className="sup-pair">
                          <label className="field">
                            <span className="field-label">Quantity</span>
                            <input className="input" type="number" name="quantity" min="0.001" step="any" required />
                          </label>
                          <label className="field">
                            <span className="field-label">Unit price (USD)</span>
                            <input className="input" type="number" name="unitPrice" min="0.0001" step="any" required />
                          </label>
                        </div>
                        <div className="sup-pair">
                          <label className="field">
                            <span className="field-label">Department</span>
                            <input className="input" name="department" maxLength={80} />
                          </label>
                          <label className="field">
                            <span className="field-label">Promised delivery date</span>
                            <DateInput className="input" name="promisedDate" />
                          </label>
                        </div>
                        <p className="xs muted">Every purchase order is approved by someone whose limit covers the total, and never by the person who raised it.</p>
                        <div>
                          <Submit size="sm" variant="default">Send for approval</Submit>
                        </div>
                      </ActionForm>
                    </Reveal>
                  </div>
                ) : null}
              </Panel>
            </>
          ) : null}

          {tab === "commercial" ? (
            <>
              <Panel title="Quotations" flush>
                {d.quotations.length ? (
                  <div className="table-wrap">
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
                            <td className="r tnum">{usd(q.unit_price, { cents: true })}</td>
                            <td>{q.payment_terms ?? <span className="muted">Not available</span>}</td>
                            <td className="r tnum">{q.delivery_days != null ? `${q.delivery_days} days` : <span className="muted">Not available</span>}</td>
                            <td>{fmtDate(q.received_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty title="No quotations">Quotes this supplier sends for your sourcing events appear here.</Empty>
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
                  <Empty title="No negotiations">Negotiations with this supplier appear here with their status.</Empty>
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
                  <Empty title="No contracts">Contracts with this supplier appear here with their end date and value.</Empty>
                )}
              </Panel>
            </>
          ) : null}
        </div>

        <div className="stack">
          <Panel title="At a glance">
            <Dl
              items={[
                ["Categories", s.categoryList.join(", ") || "None"],
                ["Supplier since", fmtDate(s.created_at)],
              ]}
            />
            {s.description ? <p className="small ink2 mt-3">{s.description}</p> : null}
          </Panel>
          <Panel title="Contacts" flush note="RFQs go to the first verified contact with an email address.">
            {d.contacts.length ? (
              <ul className="list-plain list-rows">
                {d.contacts.map((c) => (
                  <li key={c.id}>
                    <div className="row-between">
                      <span className="strong">{c.name}</span>
                      {c.verified ? <Provenance p="verified" /> : <Badge tone="warn">Unverified</Badge>}
                    </div>
                    <div className="small ink2">{[c.role, c.email, c.phone].filter(Boolean).join(", ")}</div>
                    {manage ? (
                      <div className="sup-row-actions">
                        <Reveal label="Edit" size="sm" variant="ghost">
                          <ActionForm action={updateContactAction} className="stack">
                            <input type="hidden" name="contactId" value={c.id} />
                            <input className="input" name="name" defaultValue={c.name} aria-label="Name" required />
                            <input className="input" name="email" type="email" defaultValue={c.email ?? ""} aria-label="Email" placeholder="Email" />
                            <input className="input" name="phone" defaultValue={c.phone ?? ""} aria-label="Phone" placeholder="Phone" />
                            <input className="input" name="role" defaultValue={c.role ?? ""} aria-label="Role" placeholder="Role" />
                            <p className="xs muted">Changing the email address marks the contact unverified.</p>
                            <div>
                              <Submit size="sm" variant="default">Save contact</Submit>
                            </div>
                          </ActionForm>
                        </Reveal>
                        <ActionForm action={setContactVerifiedAction} inline confirm={c.verified ? undefined : "Mark as verified only after confirming this address with the supplier by phone or another channel you already trust. Continue?"}>
                          <input type="hidden" name="contactId" value={c.id} />
                          <input type="hidden" name="verified" value={c.verified ? "0" : "1"} />
                          <Submit size="sm" variant="ghost">{c.verified ? "Mark unverified" : "Mark verified"}</Submit>
                        </ActionForm>
                        <ActionForm action={removeContactAction} inline confirm={`Remove ${c.name}?`}>
                          <input type="hidden" name="contactId" value={c.id} />
                          <Submit size="sm" variant="ghost">Remove</Submit>
                        </ActionForm>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No contacts">Add a contact with an email address so RFQs and negotiation messages can be sent.</Empty>
            )}
            {manage ? (
              <div className="sup-panel-foot">
                <Reveal label="Add contact" size="sm">
                  <ActionForm action={addContactAction} className="stack" resetOnSuccess>
                    <input type="hidden" name="supplierId" value={s.id} />
                    <input className="input" name="name" aria-label="Name" placeholder="Name" required />
                    <input className="input" name="email" type="email" aria-label="Email" placeholder="Email" />
                    <input className="input" name="phone" aria-label="Phone" placeholder="Phone" />
                    <input className="input" name="role" aria-label="Role" placeholder="Role, for example Account manager" />
                    <div>
                      <Submit size="sm" variant="default">Add contact</Submit>
                    </div>
                  </ActionForm>
                </Reveal>
              </div>
            ) : null}
          </Panel>

          <Panel title="Documents" flush note="Certificates, price lists, agreements. Downloads are limited to your organization.">
            {documents.length ? (
              <ul className="list-plain list-rows">
                {documents.map((doc) => (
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
                    {manage ? (
                      <ActionForm action={deleteSupplierDocumentAction} inline confirm={`Delete ${doc.file_name}?`}>
                        <input type="hidden" name="documentId" value={doc.id} />
                        <Submit size="sm" variant="ghost">Delete</Submit>
                      </ActionForm>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No documents">Certificates, price lists and agreements uploaded for this supplier appear here.</Empty>
            )}
            {manage ? (
              <div className="sup-panel-foot">
                <ActionForm action={uploadSupplierDocumentAction} resetOnSuccess>
                  <input type="hidden" name="supplierId" value={s.id} />
                  <label className="field">
                    <span className="field-label">Upload a PDF, DOCX or TXT file (up to 4 MB)</span>
                    <FileInput className="input" name="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" required />
                  </label>
                  <div className="mt-2">
                    <Submit size="sm" variant="default" pendingText="Uploading…">Upload</Submit>
                  </div>
                </ActionForm>
              </div>
            ) : null}
          </Panel>

          <Panel title="Payment details" note={s.payment_details_changed_at ? `Last changed ${relative(s.payment_details_changed_at)}` : "Only a fingerprint is stored; full bank details stay in your payment system."}>
            {manage ? (
              <div>
                <Reveal label="Update payment details" size="sm">
                  <ActionForm action={updatePaymentDetailsAction} resetOnSuccess>
                    <input type="hidden" name="id" value={s.id} />
                    <div className="sup-form-stack">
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
            <Panel title="Classification">
              <ActionForm action={setSupplierStatusAction}>
                <input type="hidden" name="id" value={s.id} />
                <label className="field">
                  <span className="field-label">Status</span>
                  <div className="row">
                    <select key={s.status} className="select" name="status" defaultValue={s.status}>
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
                    <select key={s.risk} className="select" name="risk" defaultValue={s.risk}>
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
          {manage ? (
            <Panel title="Supplier details">
              <Reveal label="Edit details" size="sm">
                <ActionForm action={updateSupplierAction} className="stack">
                  <input type="hidden" name="id" value={s.id} />
                  <label className="field">
                    <span className="field-label">Name</span>
                    <input className="input" name="name" defaultValue={s.name} required />
                  </label>
                  <label className="field">
                    <span className="field-label">Description</span>
                    <textarea className="textarea" name="description" defaultValue={s.description} />
                  </label>
                  <label className="field">
                    <span className="field-label">Website</span>
                    <input className="input" name="website" type="url" defaultValue={s.website ?? ""} placeholder="https://" />
                  </label>
                  <div className="sup-pair">
                    <input className="input" name="city" defaultValue={s.city ?? ""} aria-label="City" placeholder="City" />
                    <input className="input" name="country" defaultValue={s.country ?? ""} aria-label="Country" placeholder="Country" />
                  </div>
                  <select className="select" name="region" defaultValue={s.region ?? ""} aria-label="Region">
                    <option value="">No region</option>
                    {["North America", "Europe", "Asia Pacific", "Latin America", "Middle East & Africa"].map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <label className="field">
                    <span className="field-label">Categories, separated by commas</span>
                    <input className="input" name="categories" defaultValue={s.categoryList.join(", ")} />
                  </label>
                  <div className="sup-pair">
                    <label className="field">
                      <span className="field-label">Minimum order</span>
                      <input className="input" name="minOrderQty" type="number" min="0" defaultValue={s.min_order_qty ?? ""} />
                    </label>
                    <label className="field">
                      <span className="field-label">Lead time (days)</span>
                      <input className="input" name="leadTimeDays" type="number" min="0" defaultValue={s.lead_time_days ?? ""} />
                    </label>
                  </div>
                  <div>
                    <Submit size="sm" variant="default">Save details</Submit>
                  </div>
                </ActionForm>
              </Reveal>
              <div className="mt-3">
                <ActionForm action={setSupplierArchivedAction} inline confirm={s.archived_at ? undefined : `Archive ${s.name}? It will be hidden from lists and sourcing. Its history is kept.`}>
                  <input type="hidden" name="id" value={s.id} />
                  <input type="hidden" name="archived" value={s.archived_at ? "0" : "1"} />
                  <Submit size="sm" variant="ghost">{s.archived_at ? "Restore supplier" : "Archive supplier"}</Submit>
                </ActionForm>
              </div>
            </Panel>
          ) : null}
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
