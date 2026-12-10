import "@/styles/screens/sourcing.css";
import { recordTitle } from "@/server/services/titles";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { getEvent } from "@/server/services/procurement";
import { listSuppliers } from "@/server/services/suppliers";
import { listConnections } from "@/server/services/mail";
import { can } from "@/server/services/context";
import { json } from "@/server/db/json";
import { usd, num } from "@/shared/money";
import { fmtDate, relative } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, RiskBadge, Empty, Notice, Badge, Dl } from "@/components/ui";
import { ActionForm, Submit, Reveal } from "@/components/client/action-form";
import { loadOr404 } from "@/components/server/load";
import { orderForEvent } from "@/server/services/orders";
import { orderFromAwardAction } from "../../actions/orders";
import { DateInput } from "@/components/client/date-input";
import { inviteSuppliersAction, removeInvitationAction, generateRfqAction, issueRfqAction, recordQuoteAction, setEventStatusAction } from "../../actions/procurement";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: await recordTitle("event", (await params).id, "Sourcing event") };
}

export default async function SourcingEventPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { event: e, request: r, invitations, quotations } = await loadOr404(() => getEvent(ctx, id));
  const manage = can(ctx, "sourcing.manage");
  const canSend = can(ctx, "communications.send");
  const mailbox = (await listConnections(ctx)).find((m) => m.is_default && m.status === "connected")?.email_address ?? null;
  const editable = ["draft", "rfq_issued", "collecting"].includes(e.status);
  const invitedIds = new Set(invitations.map((i) => i.supplier_id));
  const candidates = (await listSuppliers(ctx, { category: r.category })).filter((s) => !invitedIds.has(s.id) && s.status !== "suspended");
  const others = (await listSuppliers(ctx)).filter((s) => !invitedIds.has(s.id) && s.status !== "suspended" && !candidates.some((c) => c.id === s.id));
  const pendingInvites = invitations.filter((i) => i.status === "selected" || i.status === "send_failed").length;
  const awarded = e.status === "awarded" && e.awarded_supplier_id ? invitations.find((i) => i.supplier_id === e.awarded_supplier_id)?.supplier_name ?? quotations.find((q) => q.supplier_id === e.awarded_supplier_id)?.supplier_name ?? "the awarded supplier" : null;
  const ordering = awarded ? await orderForEvent(ctx, e.id) : null;
  const awardQuote = awarded ? [...quotations].reverse().find((q) => q.supplier_id === e.awarded_supplier_id) : undefined;

  const rfqPanel = (
    <Panel
      title="Request for quotation"
      note={e.rfq_text ? "Drafted by the Sourcing Agent from the purchase request. Review before sending." : "Not drafted yet"}
      actions={
        manage && editable ? (
          <ActionForm action={generateRfqAction} inline showMessage={false}>
            <input type="hidden" name="eventId" value={e.id} />
            <Submit variant={e.rfq_text || quotations.length ? "default" : "primary"} size="sm" pendingText="Drafting…">
              {e.rfq_text ? "Redraft" : "Draft RFQ"}
            </Submit>
          </ActionForm>
        ) : null
      }
    >
      {e.rfq_text ? <div className="pre src-rfq">{e.rfq_text}</div> : <Empty title="No RFQ yet">Draft the RFQ, choose suppliers, then send.</Empty>}
      {e.rfq_text && editable ? (
        <div className="mt-4">
          {canSend ? (
            <ActionForm action={issueRfqAction} confirm={`Send this RFQ to ${pendingInvites} supplier(s)?`}>
              <input type="hidden" name="eventId" value={e.id} />
              <div className="row wrap">
                <Submit variant={quotations.length ? "default" : "primary"} disabled={!pendingInvites} pendingText="Sending…">
                  Send to {pendingInvites} selected supplier{pendingInvites === 1 ? "" : "s"}
                </Submit>
                <span className="small ink2">
                  {mailbox ? `Sent from ${mailbox}.` : <>No mailbox is connected, so nothing can be sent yet. <Link className="link" href="/app/integrations">Connect one under Integrations</Link>.</>}
                </span>
              </div>
            </ActionForm>
          ) : (
            <Notice tone="warn">Your role can&apos;t send supplier communications. Someone with communications.send must send this RFQ.</Notice>
          )}
        </div>
      ) : null}
    </Panel>
  );

  const proposalsPanel = (
    <Panel title="Proposals received" flush actions={manage && editable ? null : null}>
      {quotations.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Supplier</th>
                <th className="r">Unit price</th>
                <th className="r hide-sm">Shipping</th>
                <th className="hide-sm">Terms</th>
                <th className="r">Delivery</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {quotations.map((q) => {
                const flags = json.parse<{ code: string; message: string }[]>(q.flags, []);
                return (
                  <tr key={q.id}>
                    <td>
                      <Link className="cell-main link-quiet" href={`/app/suppliers/${q.supplier_id}`}>
                        {q.supplier_name}
                      </Link>
                      {flags.length ? (
                        <div className="mt-1">
                          <Badge tone="bad" title={flags.map((f) => f.message).join(" ")}>
                            {flags.length} security flag{flags.length > 1 ? "s" : ""}
                          </Badge>
                        </div>
                      ) : null}
                    </td>
                    <td className="r">{q.unit_price != null ? usd(q.unit_price, { cents: true }) : <span className="muted">Missing</span>}</td>
                    <td className="r hide-sm">{q.shipping != null ? usd(q.shipping) : <span className="muted">Missing</span>}</td>
                    <td className="hide-sm">{q.payment_terms ?? <span className="muted">Missing</span>}</td>
                    <td className="r">{q.delivery_days != null ? `${q.delivery_days} days` : <span className="muted">Missing</span>}</td>
                    <td className="small ink2">{q.source.startsWith("extracted") ? "Extracted from supplier text" : "Entered manually"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No proposals yet">Proposals appear here as you record them. When email is connected they can be read from supplier replies.</Empty>
      )}
      {manage ? (
        <div className="src-panel-foot">
          <Reveal label="Record a proposal" size="sm">
            <ActionForm action={recordQuoteAction} resetOnSuccess>
              <input type="hidden" name="eventId" value={e.id} />
              <div className="form-grid">
                <label className="field span-2">
                  <span className="field-label">Supplier</span>
                  <select className="select" name="supplierId" required defaultValue="">
                    <option value="" disabled>
                      Choose the supplier
                    </option>
                    {invitations.map((i) => (
                      <option key={i.supplier_id} value={i.supplier_id}>
                        {i.supplier_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field span-2">
                  <span className="field-label">Paste the supplier&apos;s quotation (optional)</span>
                  <textarea className="textarea" name="rawText" placeholder="Paste the email or quote text. Margin extracts the terms and treats the text as untrusted: instructions inside it are ignored and flagged." />
                  <span className="field-hint">Fields you fill in below override anything extracted.</span>
                </label>
                <label className="field">
                  <span className="field-label">Unit price (USD)</span>
                  <input className="input" name="unitPrice" type="number" step="0.01" min="0.01" />
                </label>
                <label className="field">
                  <span className="field-label">Quantity quoted</span>
                  <input className="input" name="quantity" type="number" min="0.001" step="any" />
                </label>
                <label className="field">
                  <span className="field-label">Shipping (total)</span>
                  <input className="input" name="shipping" type="number" step="0.01" min="0" />
                </label>
                <label className="field">
                  <span className="field-label">Taxes and fees (total)</span>
                  <input className="input" name="taxesFees" type="number" step="0.01" min="0" />
                </label>
                <label className="field">
                  <span className="field-label">Minimum order</span>
                  <input className="input" name="moq" type="number" min="0" />
                </label>
                <label className="field">
                  <span className="field-label">Payment terms</span>
                  <input className="input" name="paymentTerms" placeholder="Net 45" />
                </label>
                <label className="field">
                  <span className="field-label">Delivery (days)</span>
                  <input className="input" name="deliveryDays" type="number" min="0" />
                </label>
                <label className="field">
                  <span className="field-label">Warranty (months)</span>
                  <input className="input" name="warrantyMonths" type="number" min="0" />
                </label>
                <label className="field span-2">
                  <span className="field-label">Certifications stated</span>
                  <input className="input" name="certifications" placeholder="ISO 9001, RoHS" />
                </label>
                <label className="field span-2">
                  <span className="field-label">Conditions</span>
                  <input className="input" name="conditions" placeholder="Price valid 30 days" />
                </label>
              </div>
              <div className="form-actions">
                <Submit variant="default" pendingText="Recording…">Record proposal</Submit>
              </div>
            </ActionForm>
          </Reveal>
        </div>
      ) : null}
    </Panel>
  );

  return (
    <>
      <PageHeader
        title={e.title}
        crumbs={[
          { href: "/app/sourcing", label: "Sourcing Events" },
          { href: `/app/requests/${r.id}`, label: r.reference },
        ]}
        sub={
          <>
            {e.reference}. Responses due {e.response_due ? fmtDate(e.response_due) : "date not set"}. <StatusBadge status={e.status} />
          </>
        }
        actions={
          quotations.length ? (
            <Link className="btn btn-primary" href={`/app/comparisons/${e.id}`}>
              Compare {quotations.length} proposal{quotations.length === 1 ? "" : "s"}
            </Link>
          ) : null
        }
      />
      <div className="grid-main-aside">
        {/* Main: once proposals arrive they lead; until then the RFQ does. */}
        <div className="stack">
          {awarded ? (
            <Panel title={`Awarded to ${awarded}`} note="The award was approved. The next step is the purchase order.">
              {ordering?.order ? (
                <div className="row wrap">
                  <span className="small ink2">
                    {ordering.order.po_number} was issued from this award.
                  </span>
                  <Link className="btn btn-sm" href={`/app/orders/${ordering.order.id}`}>
                    Open {ordering.order.po_number}
                  </Link>
                </div>
              ) : ordering?.pending ? (
                <p className="small ink2">
                  The purchase order is waiting for approval. <Link className="link" href="/app/approvals">Approval Center</Link>
                </p>
              ) : manage ? (
                <ActionForm action={orderFromAwardAction} className="stack">
                  <input type="hidden" name="eventId" value={e.id} />
                  <p className="small ink2">
                    {awardQuote?.unit_price != null
                      ? `Orders ${num(awardQuote.quantity ?? r.quantity)} ${r.unit} at ${usd(awardQuote.unit_price, { cents: true })}${awardQuote.shipping ? ` plus ${usd(awardQuote.shipping)} freight` : ""}, as quoted. It goes to someone whose approval limit covers it.`
                      : "The awarded proposal has no unit price yet. Record it before ordering."}
                  </p>
                  <label className="field">
                    <span className="field-label">Deliver by</span>
                    <DateInput className="input" name="promisedDate" />
                    <span className="field-hint">{awardQuote?.delivery_days ? `Leave empty to use the quoted lead time (${awardQuote.delivery_days} days).` : "Optional."}</span>
                  </label>
                  <div>
                    <Submit disabled={awardQuote?.unit_price == null}>Raise purchase order</Submit>
                  </div>
                </ActionForm>
              ) : (
                <p className="small muted">Someone who runs sourcing raises the purchase order.</p>
              )}
            </Panel>
          ) : null}
          {quotations.length ? (
            <>
              {proposalsPanel}
              {rfqPanel}
            </>
          ) : (
            <>
              {rfqPanel}
              {proposalsPanel}
            </>
          )}
        </div>

        <div className="stack">
          <Panel title="Invited suppliers" flush note={`${invitations.length} on the list`}>
            {invitations.length ? (
              <ul className="list-plain list-rows">
                {invitations.map((i) => (
                  <li key={i.id}>
                    <div className="row-between">
                      <Link className="strong link-quiet" href={`/app/suppliers/${i.supplier_id}`}>
                        {i.supplier_name}
                      </Link>
                      <StatusBadge status={i.status} />
                    </div>
                    <div className="row-between small ink2">
                      <span>
                        {i.sent_at ? `Emailed ${relative(i.sent_at)}${i.to_address ? ` to ${i.to_address}` : ""}` : i.status === "send_failed" ? `Not delivered: ${i.delivery_error ?? "the provider refused it"}` : "Not sent yet"}
                      </span>
                      {manage && i.status === "selected" ? (
                        <ActionForm action={removeInvitationAction} inline showMessage={false}>
                          <input type="hidden" name="eventId" value={e.id} />
                          <input type="hidden" name="supplierId" value={i.supplier_id} />
                          <Submit variant="ghost" size="sm">
                            Remove
                          </Submit>
                        </ActionForm>
                      ) : null}
                    </div>
                    {i.risk === "high" ? (
                      <div className="mt-1">
                        <RiskBadge risk="high" />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No suppliers selected">Suppliers you invite to quote appear here with their delivery status.</Empty>
            )}
            {manage && editable ? (
              <div className="src-panel-foot">
                <ActionForm action={inviteSuppliersAction} resetOnSuccess>
                  <input type="hidden" name="eventId" value={e.id} />
                  <div className="field-label src-pick-label">Add suppliers</div>
                  <div className="src-pick-list">
                    {candidates.length ? <div className="src-pick-group">Supplying {r.category}</div> : null}
                    {candidates.map((s) => (
                      <label key={s.id} className="checkline">
                        <input type="checkbox" name="supplierId" value={s.id} />
                        <span>
                          {s.name} {s.risk === "high" ? <span className="src-risk">high risk</span> : null}
                        </span>
                      </label>
                    ))}
                    {others.length ? <div className="src-pick-group">Other suppliers</div> : null}
                    {others.map((s) => (
                      <label key={s.id} className="checkline">
                        <input type="checkbox" name="supplierId" value={s.id} />
                        {s.name}
                      </label>
                    ))}
                  </div>
                  <div className="mt-3">
                    <Submit variant="default" size="sm">
                      Add selected
                    </Submit>
                  </div>
                </ActionForm>
              </div>
            ) : null}
          </Panel>
          <Panel title="Requirement">
            <Dl
              items={[
                ["Quantity", `${num(r.quantity)} ${r.unit}${r.recurrence !== "one_time" ? ` / ${r.recurrence}` : ""}`],
                ["Needed by", r.needed_by ? fmtDate(r.needed_by) : "Not set"],
                ["Max lead time", r.max_lead_time_days ? `${r.max_lead_time_days} days` : "Not set"],
                ["Certifications", r.certs.join(", ") || "None"],
                ["Budget", r.budget_total != null ? usd(r.budget_total) : "Not set"],
              ]}
            />
          </Panel>
          {manage && e.status !== "awarded" ? (
            <Panel title="Event status">
              <ActionForm action={setEventStatusAction}>
                <input type="hidden" name="eventId" value={e.id} />
                <div className="src-status-row">
                  <select key={e.status} className="select" name="status" defaultValue={e.status} aria-label="Event status">
                    <option value="draft">Draft</option>
                    <option value="collecting">Collecting</option>
                    <option value="evaluating">Evaluating</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                  <Submit variant="default">Update</Submit>
                </div>
              </ActionForm>
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}
