import "@/styles/screens/governance.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listRequests } from "@/server/services/procurement";
import { can } from "@/server/services/context";
import { usd, num } from "@/shared/money";
import { fmtDate, relative } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Icon, Empty, statusLabel } from "@/components/ui";
import { DataTable } from "@/components/client/data-table";

export const metadata = { title: "Purchase Requests" };

const STATUSES = ["submitted", "sourcing", "negotiating", "awarded", "closed", "cancelled"];

export default async function RequestsPage() {
  const ctx = await requireCtx();
  const rows = await listRequests(ctx);
  const canCreate = can(ctx, "requests.create");
  return (
    <>
      <PageHeader
        title="Purchase Requests"
        sub="Everything your teams have asked to buy, and how far each request has progressed toward an approved supplier."
        actions={
          canCreate ? (
            <Link href="/app/requests/new" className="btn btn-primary">
              <Icon name="plus" size={14} />
              New request
            </Link>
          ) : null
        }
      />
      <Panel flush>
        {rows.length === 0 ? (
          <Empty title="No purchase requests yet" action={canCreate ? <Link href="/app/requests/new" className="btn btn-primary">Create the first request</Link> : undefined}>
            A request describes what you need. Margin turns it into an RFQ, a comparison and, if you want, a negotiation.
          </Empty>
        ) : (
          <DataTable
            searchPlaceholder="Search requests"
            filters={[{ key: "status", label: "Status", options: STATUSES.map((s) => ({ value: s, label: statusLabel(s) })) }]}
            initialSort={{ key: "created", dir: "desc" }}
            columns={[
              { key: "title", label: "Request" },
              { key: "department", label: "Department", hideSm: true },
              { key: "quantity", label: "Quantity", align: "right" },
              { key: "budget", label: "Budget", align: "right", hideSm: true },
              { key: "needed", label: "Needed by", hideSm: true },
              { key: "status", label: "Status" },
              { key: "created", label: "Submitted", hideSm: true },
            ]}
            rows={rows.map((r) => ({
              id: r.id,
              href: `/app/requests/${r.id}`,
              search: `${r.reference} ${r.title} ${r.category} ${r.department} ${r.requester_name ?? ""}`,
              filter: { status: r.status },
              sort: { title: r.title, department: r.department, quantity: r.quantity, budget: r.budget_total, needed: r.needed_by, status: r.status, created: r.created_at },
              cells: {
                title: (
                  <>
                    <Link href={`/app/requests/${r.id}`} className="cell-main link-quiet">
                      {r.title}
                    </Link>
                    <div className="cell-sub">
                      {r.reference}, {r.category}
                    </div>
                  </>
                ),
                department: r.department,
                quantity: `${num(r.quantity)} ${r.unit}${r.recurrence !== "one_time" ? ` / ${r.recurrence}` : ""}`,
                budget: r.budget_total != null ? usd(r.budget_total) : <span className="muted">Not set</span>,
                needed: r.needed_by ? fmtDate(r.needed_by) : <span className="muted">Not set</span>,
                status: <StatusBadge status={r.status} />,
                created: (
                  <span className="small ink2">
                    {relative(r.created_at)}
                    {r.requester_name ? ` by ${r.requester_name}` : ""}
                  </span>
                ),
              },
            }))}
          />
        )}
      </Panel>
    </>
  );
}
