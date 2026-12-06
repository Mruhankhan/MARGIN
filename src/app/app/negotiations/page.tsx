import "@/styles/screens/sourcing.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listNegotiations } from "@/server/services/negotiations";
import { can } from "@/server/services/context";
import { usd } from "@/shared/money";
import { relative } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Icon, Empty, Badge, statusLabel } from "@/components/ui";
import { DataTable } from "@/components/client/data-table";

export const metadata = { title: "Negotiations" };

const MODE_LABEL: Record<string, string> = { copilot: "Copilot", assisted: "Assisted", delegated: "Delegated" };

export default async function NegotiationsPage() {
  const ctx = await requireCtx();
  const rows = await listNegotiations(ctx);
  return (
    <>
      <PageHeader
        title="Negotiations"
        sub="Each negotiation runs inside a price corridor a person signed off: a target, a hard maximum, required terms and a round limit."
        actions={
          can(ctx, "negotiations.manage") ? (
            <Link className="btn btn-primary" href="/app/negotiations/new" data-tour="new-negotiation">
              <Icon name="plus" size={14} />
              New negotiation
            </Link>
          ) : null
        }
      />
      <Panel flush tour="negotiations-table">
        {rows.length === 0 ? (
          <Empty title="No negotiations" action={<Link className="btn" href="/app/negotiations/new">Start one</Link>}>
            Negotiations you start appear here with the supplier&apos;s latest offer against your target and maximum.
          </Empty>
        ) : (
          <DataTable
            searchPlaceholder="Search supplier or objective"
            initialSort={{ key: "updated", dir: "desc" }}
            filters={[
              { key: "status", label: "Status", options: ["draft", "active", "awaiting_approval", "awaiting_supplier", "escalated", "agreed", "approved", "closed", "cancelled"].map((s) => ({ value: s, label: statusLabel(s) })) },
              { key: "mode", label: "Mode", options: Object.entries(MODE_LABEL).map(([value, label]) => ({ value, label })) },
            ]}
            columns={[
              { key: "supplier", label: "Supplier" },
              { key: "status", label: "Status" },
              { key: "mode", label: "Mode", hideSm: true },
              { key: "offer", label: "Supplier offer", align: "right" },
              { key: "corridor", label: "Target to max", align: "right", hideSm: true },
              { key: "savings", label: "Annual savings at offer", align: "right", hideSm: true },
              { key: "updated", label: "Updated", hideSm: true },
            ]}
            rows={rows.map((n) => ({
              id: n.id,
              href: `/app/negotiations/${n.id}`,
              search: `${n.reference} ${n.supplier_name} ${n.objective}`,
              filter: { status: n.status, mode: n.mode },
              sort: { supplier: n.supplier_name, status: n.status, mode: n.mode, offer: n.supplier_price, corridor: n.target_price, savings: n.potentialSavings, updated: n.updated_at },
              cells: {
                supplier: (
                  <>
                    <Link className="cell-main link-quiet" href={`/app/negotiations/${n.id}`}>
                      {n.supplier_name}
                    </Link>
                    <div className="cell-sub">
                      {n.reference}, {n.objective.length > 60 ? n.objective.slice(0, 60) + "…" : n.objective}
                    </div>
                  </>
                ),
                status: <StatusBadge status={n.status} />,
                mode: <Badge tone={n.mode === "delegated" ? "copper" : "neutral"} dot={false}>{MODE_LABEL[n.mode]}</Badge>,
                offer: (
                  <span className={n.supplier_price != null && n.supplier_price > n.max_price ? "neg" : ""}>
                    {n.supplier_price != null ? usd(n.supplier_price, { cents: true }) : <span className="src-none">No offer yet</span>}
                  </span>
                ),
                corridor: (
                  <span className="ink2">
                    {usd(n.target_price, { cents: true })} to {usd(n.max_price, { cents: true })}
                  </span>
                ),
                savings: n.potentialSavings != null ? usd(n.potentialSavings) : <span className="src-none">Not available</span>,
                updated: relative(n.updated_at),
              },
            }))}
          />
        )}
      </Panel>
    </>
  );
}
