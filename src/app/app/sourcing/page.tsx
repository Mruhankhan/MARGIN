import "@/styles/screens/sourcing.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listEvents } from "@/server/services/procurement";
import { fmtDate, relative } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Empty, statusLabel } from "@/components/ui";
import { DataTable } from "@/components/client/data-table";

export const metadata = { title: "Sourcing Events" };

export default async function SourcingPage() {
  const ctx = await requireCtx();
  const rows = await listEvents(ctx);
  return (
    <>
      <PageHeader
        title="Sourcing Events"
        sub="Each event turns a purchase request into an RFQ, tracks which suppliers were invited and who responded."
        actions={
          <Link href="/app/requests" className="btn">
            Start from a request
          </Link>
        }
      />
      <Panel flush>
        {rows.length === 0 ? (
          <Empty title="No sourcing events yet" action={<Link className="btn btn-primary" href="/app/requests">Open purchase requests</Link>}>
            Open a purchase request and choose Start sourcing.
          </Empty>
        ) : (
          <DataTable
            searchPlaceholder="Search events"
            initialSort={{ key: "created", dir: "desc" }}
            filters={[{ key: "status", label: "Status", options: ["draft", "collecting", "evaluating", "awarded", "cancelled"].map((s) => ({ value: s, label: statusLabel(s) })) }]}
            columns={[
              { key: "title", label: "Event" },
              { key: "status", label: "Status" },
              { key: "responses", label: "Responses", align: "right" },
              { key: "due", label: "Due", hideSm: true },
              { key: "created", label: "Created", hideSm: true },
            ]}
            rows={rows.map((e) => ({
              id: e.id,
              href: `/app/sourcing/${e.id}`,
              search: `${e.reference} ${e.title} ${e.request_reference}`,
              filter: { status: e.status },
              sort: { title: e.title, status: e.status, responses: e.responses, due: e.response_due, created: e.created_at },
              cells: {
                title: (
                  <>
                    <Link className="cell-main link-quiet" href={`/app/sourcing/${e.id}`}>
                      {e.title}
                    </Link>
                    <div className="cell-sub">
                      {e.reference}, from {e.request_reference}
                    </div>
                  </>
                ),
                status: <StatusBadge status={e.status} />,
                responses: (
                  <span className="tnum">
                    {e.responses} of {e.invited}
                  </span>
                ),
                due: e.response_due ? fmtDate(e.response_due) : <span className="src-none">Not set</span>,
                created: relative(e.created_at),
              },
            }))}
          />
        )}
      </Panel>
    </>
  );
}
