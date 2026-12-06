import "@/styles/screens/governance.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listRequests, type RequestRow } from "@/server/services/procurement";
import { can } from "@/server/services/context";
import { usd, num } from "@/shared/money";
import { fmtDate, relative, daysBetween } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Icon, Empty, Avatar, Metrics, Metric, statusLabel } from "@/components/ui";
import { DataTable } from "@/components/client/data-table";

export const metadata = { title: "Purchase Requests" };

const STATUSES = ["pending_approval", "submitted", "sourcing", "negotiating", "awarded", "closed", "cancelled"];
const DONE = new Set(["awarded", "closed", "cancelled"]);

/** What the request is worth: its budget, or the quantity at the estimated unit price. */
function amountOf(r: RequestRow): { value: number | null; estimated: boolean } {
  if (r.budget_total != null) return { value: r.budget_total, estimated: false };
  if (r.estimated_unit_price != null) return { value: r.estimated_unit_price * r.quantity, estimated: true };
  return { value: null, estimated: false };
}

function NeededBy({ r, today }: { r: RequestRow; today: Date }) {
  if (!r.needed_by) return <span className="muted">Not set</span>;
  const days = daysBetween(today, r.needed_by);
  const open = !DONE.has(r.status);
  const note = !open ? null : days < 0 ? `${-days} ${days === -1 ? "day" : "days"} late` : days === 0 ? "Due today" : days <= 30 ? `In ${days} ${days === 1 ? "day" : "days"}` : null;
  return (
    <>
      <div className="tnum">{fmtDate(r.needed_by)}</div>
      {note ? (
        <div className="cell-sub req-due" data-late={days < 0 ? "true" : undefined}>
          {note}
        </div>
      ) : null}
    </>
  );
}

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const initialStatus = sp.status && STATUSES.includes(sp.status) ? sp.status : undefined;
  const rows = await listRequests(ctx);
  const canCreate = can(ctx, "requests.create");
  const today = new Date();

  const open = rows.filter((r) => !DONE.has(r.status));
  const waiting = rows.filter((r) => r.status === "pending_approval").length;
  const inFlight = open.reduce((sum, r) => sum + (amountOf(r).value ?? 0), 0);
  const dueSoon = open.filter((r) => r.needed_by && daysBetween(today, r.needed_by) <= 30);
  const late = dueSoon.filter((r) => daysBetween(today, r.needed_by!) < 0).length;

  return (
    <>
      <PageHeader
        title="Purchase Requests"
        sub="What your teams need to buy, and how far each request has moved toward an approved supplier."
        actions={
          canCreate ? (
            <Link href="/app/requests/new" className="btn btn-primary" data-tour="new-request">
              <Icon name="plus" size={14} />
              New request
            </Link>
          ) : null
        }
      />
      {rows.length > 0 ? (
        <Metrics cols={4}>
          <Metric label="Open requests" value={open.length} foot={`${rows.length - open.length} awarded or closed`} />
          <Metric label="Waiting for approval" value={waiting} foot={waiting ? "A person with the right limit decides" : "Nothing waiting"} href={waiting ? "/app/approvals" : undefined} tone={waiting ? "warn" : undefined} />
          <Metric label="Value in progress" value={usd(inFlight, { compact: true })} foot="Budget, or quantity at the estimate" />
          <Metric label="Needed within 30 days" value={dueSoon.length} foot={late ? `${late} past the needed-by date` : "None late"} />
        </Metrics>
      ) : null}
      <Panel flush tour="requests-table">
        {rows.length === 0 ? (
          <Empty title="No purchase requests yet" action={canCreate ? <Link href="/app/requests/new" className="btn btn-primary">Create the first request</Link> : undefined}>
            A request describes what you need. Margin turns it into an RFQ, a comparison and, if you want, a negotiation.
          </Empty>
        ) : (
          <DataTable
            searchPlaceholder="Search requests, references, people"
            caption="Purchase requests"
            filters={[{ key: "status", label: "Status", tabs: true, options: STATUSES.map((s) => ({ value: s, label: statusLabel(s) })) }]}
            initialFilter={initialStatus ? { status: initialStatus } : undefined}
            initialSort={{ key: "created", dir: "desc" }}
            empty="No requests match this view. Clear the search or pick another status."
            columns={[
              { key: "title", label: "Request" },
              { key: "requester", label: "Requested by", hideSm: true },
              { key: "amount", label: "Amount", align: "right" },
              { key: "supplier", label: "Supplier", hideSm: true },
              { key: "needed", label: "Needed by", hideSm: true },
              { key: "status", label: "Status" },
              { key: "created", label: "Submitted", hideSm: true },
            ]}
            rows={rows.map((r) => {
              const amount = amountOf(r);
              return {
                id: r.id,
                href: `/app/requests/${r.id}`,
                search: `${r.reference} ${r.title} ${r.category} ${r.department} ${r.requester_name ?? ""} ${r.supplier_name ?? ""}`,
                filter: { status: r.status },
                sort: { title: r.title, requester: r.requester_name, amount: amount.value, supplier: r.supplier_name ?? null, needed: r.needed_by, status: r.status, created: r.created_at },
                cells: {
                  title: (
                    <>
                      <Link href={`/app/requests/${r.id}`} className="cell-main link-quiet">
                        {r.title}
                      </Link>
                      <div className="cell-sub">
                        <span className="tnum">{r.reference}</span>, {r.category}, {num(r.quantity)} {r.unit}
                        {r.recurrence !== "one_time" ? ` a ${r.recurrence}` : ""}
                      </div>
                    </>
                  ),
                  requester: r.requester_name ? (
                    <span className="cell-person">
                      <Avatar name={r.requester_name} size="sm" person />
                      <span>
                        <span className="ink2">{r.requester_name}</span>
                        <div className="cell-sub">{r.department}</div>
                      </span>
                    </span>
                  ) : (
                    <span className="muted">{r.department}</span>
                  ),
                  amount:
                    amount.value != null ? (
                      <>
                        <div className="tnum strong">{usd(amount.value)}</div>
                        <div className="cell-sub">{amount.estimated ? "Estimate" : "Budget"}</div>
                      </>
                    ) : (
                      <span className="muted">Not set</span>
                    ),
                  supplier: r.supplier_name ? <span className="ink2">{r.supplier_name}</span> : <span className="muted">{DONE.has(r.status) ? "No negotiation" : "None yet"}</span>,
                  needed: <NeededBy r={r} today={today} />,
                  status: <StatusBadge status={r.status} />,
                  created: <span className="small muted">{relative(r.created_at)}</span>,
                },
              };
            })}
          />
        )}
      </Panel>
    </>
  );
}
