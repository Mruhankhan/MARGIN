import "@/styles/screens/orders.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listOrders, type OrderRow } from "@/server/services/orders";
import { usd, num } from "@/shared/money";
import { fmtDate, daysBetween } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Empty, Metrics, Metric, statusLabel } from "@/components/ui";
import { DataTable } from "@/components/client/data-table";

export const metadata = { title: "Purchase Orders" };

const STATUSES = ["issued", "acknowledged", "partially_delivered", "delivered", "closed_short", "cancelled"];
const OPEN = new Set(["issued", "acknowledged", "partially_delivered"]);

function outstanding(o: OrderRow) {
  return OPEN.has(o.status) ? Math.max(0, o.quantity - o.received) : 0;
}

export default async function OrdersPage() {
  const ctx = await requireCtx();
  const rows = await listOrders(ctx);
  const today = new Date();
  const open = rows.filter((o) => OPEN.has(o.status));
  const openValue = open.reduce((s, o) => s + outstanding(o) * o.unit_price, 0);
  const unconfirmed = open.filter((o) => !o.acknowledged_at).length;
  const late = open.filter((o) => {
    const due = o.confirmed_date ?? o.promised_date;
    return due && daysBetween(today, due) < 0 && outstanding(o) > 0;
  }).length;

  return (
    <>
      <PageHeader
        title="Purchase Orders"
        sub="Every order issued after approval: what was ordered, what has arrived, and what is still open. Orders are created from approved purchase requests and awarded sourcing events."
      />
      {rows.length ? (
        <Metrics cols={4}>
          <Metric label="Open orders" value={open.length} foot={`${rows.length - open.length} delivered, closed or cancelled`} />
          <Metric label="Still to receive" value={usd(openValue, { compact: true })} foot="Open quantity at the order price" />
          <Metric label="Not yet confirmed" value={unconfirmed} foot={unconfirmed ? "No supplier acknowledgement recorded" : "Every open order is confirmed"} tone={unconfirmed ? "warn" : undefined} />
          <Metric label="Past the delivery date" value={late} foot={late ? "Open quantity after the promised date" : "Nothing late"} tone={late ? "warn" : undefined} />
        </Metrics>
      ) : null}
      <Panel flush>
        {rows.length === 0 ? (
          <Empty title="No purchase orders yet" action={<Link href="/app/sourcing" className="btn">Go to Sourcing Events</Link>}>
            An order is issued when someone with enough approval authority approves it. Raise one from an awarded sourcing event, or from a supplier&apos;s page.
          </Empty>
        ) : (
          <DataTable
            caption="Purchase orders"
            searchPlaceholder="Search orders, items, suppliers"
            filters={[{ key: "status", label: "Status", tabs: true, options: STATUSES.map((s) => ({ value: s, label: statusLabel(s) })) }]}
            initialSort={{ key: "ordered", dir: "desc" }}
            empty="No orders match this view."
            columns={[
              { key: "po", label: "Order" },
              { key: "supplier", label: "Supplier", hideSm: true },
              { key: "total", label: "Value", align: "right" },
              { key: "received", label: "Received", align: "right", hideSm: true },
              { key: "due", label: "Delivery", hideSm: true },
              { key: "status", label: "Status" },
              { key: "ordered", label: "Ordered", hideSm: true },
            ]}
            rows={rows.map((o) => {
              const due = o.confirmed_date ?? o.promised_date;
              const lateDays = due && outstanding(o) > 0 ? -daysBetween(today, due) : 0;
              return {
                id: o.id,
                href: `/app/orders/${o.id}`,
                search: `${o.po_number} ${o.item} ${o.supplier_name} ${o.request_reference ?? ""} ${o.department}`,
                filter: { status: o.status },
                sort: { po: o.po_number, supplier: o.supplier_name, total: o.total, received: o.quantity ? o.received / o.quantity : 0, due: due, status: o.status, ordered: o.ordered_on },
                cells: {
                  po: (
                    <>
                      <Link href={`/app/orders/${o.id}`} className="cell-main link-quiet">
                        {o.po_number}
                      </Link>
                      <div className="cell-sub">
                        {o.item}
                        {o.request_reference ? `, ${o.request_reference}` : ""}
                      </div>
                    </>
                  ),
                  supplier: <span className="ink2">{o.supplier_name}</span>,
                  total: <span className="tnum strong">{usd(o.total)}</span>,
                  received: (
                    <>
                      <div className="tnum">
                        {num(o.received)} of {num(o.quantity)}
                      </div>
                      {o.defects ? <div className="cell-sub ord-defects">{num(o.defects)} defective</div> : null}
                    </>
                  ),
                  due: due ? (
                    <>
                      <div className="tnum">{fmtDate(due)}</div>
                      {lateDays > 0 ? <div className="cell-sub ord-late">{lateDays} {lateDays === 1 ? "day" : "days"} late</div> : o.confirmed_date ? <div className="cell-sub">Confirmed</div> : null}
                    </>
                  ) : (
                    <span className="muted">Not set</span>
                  ),
                  status: <StatusBadge status={o.status} />,
                  ordered: <span className="small muted tnum">{fmtDate(o.ordered_on)}</span>,
                },
              };
            })}
          />
        )}
      </Panel>
    </>
  );
}
