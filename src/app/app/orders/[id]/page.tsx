import "@/styles/screens/orders.css";
import { recordTitle } from "@/server/services/titles";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/services/context";
import { getOrder } from "@/server/services/orders";
import { listAudit } from "@/server/services/audit";
import { loadOr404 } from "@/components/server/load";
import { usd, num } from "@/shared/money";
import { fmtDate, fmtDateTime, relative, daysBetween, latestToday } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Dl, Notice, Metrics, Metric, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { DateInput } from "@/components/client/date-input";
import { PrintButton } from "@/components/client/print-button";
import { acknowledgeOrderAction, cancelOrderAction, sendOrderAction } from "../../actions/orders";
import { recordDeliveryAction } from "../../actions/procurement";


const OPEN = new Set(["issued", "acknowledged", "partially_delivered"]);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: await recordTitle("order", (await params).id, "Purchase order") };
}

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const d = await loadOr404(() => getOrder(ctx, id));
  const o = d.order;
  const history = await listAudit(ctx, { entityId: id, limit: 30 });
  const open = OPEN.has(o.status);
  const manage = can(ctx, "sourcing.manage");
  const remaining = Math.max(0, o.quantity - o.received);
  const due = o.confirmed_date ?? o.promised_date;
  const lateDays = due && open && remaining > 0 ? -daysBetween(new Date(), due) : 0;
  const orderedValue = o.original_total ?? o.total;
  const lineAmount = o.quantity * o.unit_price;

  return (
    <>
      <PageHeader
        title={o.po_number}
        crumbs={[{ href: "/app/orders", label: "Purchase Orders" }]}
        sub={
          <span className="req-byline">
            <span>
              {num(o.quantity)} {o.unit} of {o.item} from{" "}
              <Link href={`/app/suppliers/${o.supplier_id}`} className="link-quiet strong">
                {o.supplier_name}
              </Link>
            </span>
            <StatusBadge status={o.status} />
          </span>
        }
        actions={
          <>
            <PrintButton />
            {open && can(ctx, "communications.send") ? (
              <ActionForm action={sendOrderAction} inline confirm={d.contact?.email ? `Email ${o.po_number} to ${d.contact.email}?` : undefined}>
                <input type="hidden" name="id" value={o.id} />
                <Submit variant={o.sent_at ? "default" : "primary"} pendingText="Sending…">
                  {o.sent_at ? "Email again" : "Email to supplier"}
                </Submit>
              </ActionForm>
            ) : null}
          </>
        }
      />

      {o.status === "cancelled" || o.status === "closed_short" ? (
        <div className="mb-4">
          <Notice tone="info" title={o.status === "cancelled" ? "This order was cancelled" : `Closed short at ${num(o.received)} of ${num(o.quantity)}`}>
            {d.order.cancel_reason} {d.order.cancelled_at ? `(${fmtDateTime(d.order.cancelled_at)})` : ""}
            {o.status === "closed_short" ? ` Its value counts as ${usd(o.total)}, the quantity received, instead of the ${usd(orderedValue)} ordered.` : " It no longer counts toward spend."}
          </Notice>
        </div>
      ) : null}

      <Metrics cols={4}>
        <Metric label="Order value" value={usd(o.total)} foot={o.original_total != null ? `${usd(orderedValue)} as ordered` : o.shipping ? `Includes ${usd(o.shipping)} freight` : "Quantity at the agreed price"} />
        <Metric label="Received" value={`${num(o.received)} of ${num(o.quantity)}`} foot={o.defects ? `${num(o.defects)} defective` : remaining && open ? `${num(remaining)} still open` : "Nothing outstanding"} tone={o.defects ? "warn" : undefined} />
        <Metric label={o.confirmed_date ? "Confirmed delivery" : "Promised delivery"} value={due ? fmtDate(due) : "Not set"} foot={lateDays > 0 ? `${lateDays} ${lateDays === 1 ? "day" : "days"} late` : o.confirmed_date ? "Confirmed by the supplier" : "Not yet confirmed"} tone={lateDays > 0 ? "warn" : undefined} />
        <Metric label="Approved by" value={d.approval?.decided_by_name ?? "Not recorded"} foot={d.approval?.decided_at ? fmtDate(d.approval.decided_at) : ""} />
      </Metrics>

      <div className="grid-main-aside">
        <div className="stack">
          <Panel title="Order document" note="What the supplier receives. Print it or save it as a PDF, or email it from Margin.">
            <article className="po-doc" aria-label={`Purchase order ${o.po_number}`}>
              <header className="po-doc-head">
                <div>
                  <div className="po-doc-org">{d.org.name}</div>
                  {d.org.country ? <div className="po-doc-muted">{d.org.country}</div> : null}
                </div>
                <div className="po-doc-id">
                  <div className="po-doc-kind">Purchase order</div>
                  <div className="po-doc-number tnum">{o.po_number}</div>
                  <div className="po-doc-muted tnum">Issued {fmtDate(o.ordered_on)}</div>
                </div>
              </header>
              <div className="po-doc-parties">
                <div>
                  <div className="po-doc-label">Supplier</div>
                  <div className="po-doc-strong">{o.supplier_name}</div>
                  {d.contact ? <div className="po-doc-muted">{[d.contact.name, d.contact.email].filter(Boolean).join(", ")}</div> : <div className="po-doc-muted">No contact email on record</div>}
                </div>
                <div>
                  <div className="po-doc-label">Deliver to</div>
                  <div className="po-doc-strong">{d.order.delivery_location || d.org.name}</div>
                  <div className="po-doc-muted">{o.promised_date ? `By ${fmtDate(o.promised_date)}` : "Delivery date to be confirmed"}</div>
                </div>
              </div>
              <table className="po-doc-lines">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="r">Quantity</th>
                    <th className="r">Unit price</th>
                    <th className="r">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <div className="po-doc-strong">{o.item}</div>
                      <div className="po-doc-muted">
                        {o.category}, for {o.department}
                        {o.request_reference ? `, request ${o.request_reference}` : ""}
                      </div>
                    </td>
                    <td className="r tnum">
                      {num(o.quantity)} {o.unit}
                    </td>
                    <td className="r tnum">{usd(o.unit_price, { cents: true })}</td>
                    <td className="r tnum">{usd(lineAmount, { cents: true })}</td>
                  </tr>
                </tbody>
                <tfoot>
                  {o.shipping ? (
                    <tr>
                      <td colSpan={3} className="r">
                        Freight
                      </td>
                      <td className="r tnum">{usd(o.shipping, { cents: true })}</td>
                    </tr>
                  ) : null}
                  <tr className="po-doc-total">
                    <td colSpan={3} className="r">
                      Total
                    </td>
                    <td className="r tnum">{usd(orderedValue, { cents: true })}</td>
                  </tr>
                </tfoot>
              </table>
              <dl className="po-doc-terms">
                <div>
                  <dt>Payment terms</dt>
                  <dd>{d.order.payment_terms || "As agreed"}</dd>
                </div>
                <div>
                  <dt>Approved</dt>
                  <dd>{d.approval?.decided_by_name ? `${d.approval.decided_by_name}${d.approval.decided_at ? `, ${fmtDate(d.approval.decided_at)}` : ""}` : "Under your approval policy"}</dd>
                </div>
              </dl>
              <p className="po-doc-foot">Please confirm this order and quote {o.po_number} on your acknowledgement, delivery note and invoice.</p>
            </article>
          </Panel>

          <Panel title="Receipts" note="Goods received against this order. Supplier performance is computed from these records." flush>
            {d.deliveries.length ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>Received</th>
                    <th className="r">Quantity</th>
                    <th className="r">Defective</th>
                    <th>Note</th>
                    <th className="hide-sm">Recorded by</th>
                  </tr>
                </thead>
                <tbody>
                  {d.deliveries.map((x) => (
                    <tr key={x.id}>
                      <td className="tnum">{fmtDate(x.delivered_date)}</td>
                      <td className="r tnum">{num(x.quantity)}</td>
                      <td className={`r tnum${x.defects ? " ord-defects" : ""}`}>{num(x.defects)}</td>
                      <td className="ink2">{x.note || <span className="muted">None</span>}</td>
                      <td className="hide-sm small muted">{x.recorded_by_name ?? "Unknown"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty title="Nothing received yet">Record each delivery as it arrives, including short or damaged shipments.</Empty>
            )}
            {open && manage ? (
              <div className="panel-body ord-receive">
                <ActionForm action={recordDeliveryAction} resetOnSuccess className="stack">
                  <input type="hidden" name="poId" value={o.id} />
                  <div className="form-grid">
                    <label className="field">
                      <span className="field-label">Date received</span>
                      <DateInput className="input" name="deliveredDate" required max={latestToday()} />
                    </label>
                    <label className="field">
                      <span className="field-label">Quantity received</span>
                      <input className="input" name="quantity" type="number" min="0.001" step="any" required defaultValue={remaining || undefined} inputMode="decimal" />
                    </label>
                    <label className="field">
                      <span className="field-label">Defective units</span>
                      <input className="input" name="defects" type="number" min="0" step="any" defaultValue={0} inputMode="decimal" />
                    </label>
                    <label className="field">
                      <span className="field-label">Discrepancy note</span>
                      <input className="input" name="note" maxLength={1000} placeholder="Short shipment, damage, wrong item" />
                      <span className="field-hint">Required when units are defective.</span>
                    </label>
                  </div>
                  <div>
                    <Submit variant="default">Record receipt</Submit>
                  </div>
                </ActionForm>
              </div>
            ) : null}
          </Panel>
        </div>

        <div className="stack">
          <Panel title="Supplier confirmation">
            {o.acknowledged_at ? (
              <Dl
                items={[
                  ["Recorded", fmtDateTime(o.acknowledged_at)],
                  ["Their reference", d.order.supplier_reference || "None given"],
                  ["Confirmed delivery", o.confirmed_date ? fmtDate(o.confirmed_date) : "Not given"],
                ]}
              />
            ) : open && manage ? (
              <ActionForm action={acknowledgeOrderAction} className="stack">
                <input type="hidden" name="id" value={o.id} />
                <p className="small ink2">When the supplier confirms the order by email, portal or phone, record it here.</p>
                <label className="field">
                  <span className="field-label">Their order reference</span>
                  <input className="input" name="supplierReference" maxLength={80} placeholder="SO-48213" />
                </label>
                <label className="field">
                  <span className="field-label">Delivery date they confirmed</span>
                  <DateInput className="input" name="confirmedDate" />
                </label>
                <div>
                  <Submit variant="default">Record confirmation</Submit>
                </div>
              </ActionForm>
            ) : (
              <p className="small muted">No confirmation was recorded.</p>
            )}
          </Panel>

          <Panel title="Sent to the supplier">
            {o.sent_at ? (
              <p className="small ink2">
                Emailed to {d.order.sent_to} {relative(o.sent_at)}.
              </p>
            ) : d.order.send_error ? (
              <Notice tone="warn" title="Not sent">
                {d.order.send_error}
              </Notice>
            ) : (
              <p className="small muted">Not emailed from Margin. Print it or save it as a PDF to send it another way, or email it once a mailbox is connected under Integrations.</p>
            )}
          </Panel>

          <Panel title="Linked records">
            <Dl
              items={[
                ["Supplier", <Link key="s" href={`/app/suppliers/${o.supplier_id}`}>{o.supplier_name}</Link>],
                ["Purchase request", o.request_id ? <Link key="r" href={`/app/requests/${o.request_id}`}>{o.request_reference}</Link> : "None"],
                ["Sourcing event", o.event_id ? <Link key="e" href={`/app/sourcing/${o.event_id}`}>Open the event</Link> : "None"],
              ]}
            />
          </Panel>

          {open && manage ? (
            <Panel title={o.received > 0 ? "Close the open remainder" : "Cancel this order"}>
              <ActionForm action={cancelOrderAction} className="stack" confirm={o.received > 0 ? `Cancel the ${num(remaining)} still open on ${o.po_number}?` : `Cancel ${o.po_number}? Tell the supplier too.`}>
                <input type="hidden" name="id" value={o.id} />
                <p className="small ink2">
                  {o.received > 0
                    ? `Cancels the ${num(remaining)} not yet received. The order's value drops to what arrived.`
                    : "The order stops counting toward spend. Margin doesn't notify the supplier, so tell them too."}
                </p>
                <label className="field">
                  <span className="field-label">Reason</span>
                  <textarea className="textarea gov-textarea-short" name="reason" required minLength={5} maxLength={500} placeholder="Requirement changed, supplier can't deliver" />
                </label>
                <div>
                  <Submit variant="danger">{o.received > 0 ? "Close remainder" : "Cancel order"}</Submit>
                </div>
              </ActionForm>
            </Panel>
          ) : null}

          <Panel title="History" flush>
            {history.length ? (
              <ul className="list-plain list-rows">
                {history.map((h) => (
                  <li key={h.id} className="ord-hist">
                    <span className="small">{h.action.replace("purchase_order.", "").replace(/_/g, " ")}</span>
                    <span className="xs muted">
                      {h.actor_label}, {relative(h.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="panel-body small muted">No changes recorded since the order was issued.</p>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
