import "@/styles/screens/suppliers.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listSuppliers, supplierFilterOptions } from "@/server/services/suppliers";
import { can } from "@/server/services/context";
import { usd, pct } from "@/shared/money";
import { PageHeader, Panel, StatusBadge, RiskBadge, Icon, ScoreCell, Badge, Empty, statusLabel } from "@/components/ui";
import { DataTable } from "@/components/client/data-table";

export const metadata = { title: "Suppliers" };

export default async function SuppliersPage() {
  const ctx = await requireCtx();
  const rows = await listSuppliers(ctx);
  const opts = await supplierFilterOptions(ctx);
  return (
    <>
      <PageHeader
        title="Suppliers"
        sub="Your supplier records, with a score built from facts you can trace and twelve months of spend."
        actions={
          can(ctx, "suppliers.manage") ? (
            <Link href="/app/suppliers/new" className="btn btn-primary" data-tour="add-supplier">
              <Icon name="plus" size={14} />
              Add supplier
            </Link>
          ) : null
        }
      />
      <Panel flush tour="suppliers-table">
        {rows.length === 0 ? (
          <Empty
            title="No suppliers yet"
            action={
              can(ctx, "suppliers.manage") ? (
                <Link href="/app/suppliers/new" className="btn">
                  Add supplier
                </Link>
              ) : null
            }
          >
            Supplier records, their scores and twelve months of spend appear here once a supplier is added.
          </Empty>
        ) : (
          <DataTable
            searchPlaceholder="Search name, category, city"
            initialSort={{ key: "spend", dir: "desc" }}
            filters={[
              { key: "status", label: "Status", options: ["preferred", "approved", "qualified", "prospect", "suspended"].map((s) => ({ value: s, label: statusLabel(s) })) },
              { key: "risk", label: "Risk", options: ["low", "medium", "high", "unassessed"].map((s) => ({ value: s, label: statusLabel(s) })) },
              { key: "region", label: "Region", options: opts.regions.map((r) => ({ value: r, label: r })) },
            ]}
            columns={[
              { key: "name", label: "Supplier" },
              { key: "status", label: "Status" },
              { key: "risk", label: "Risk", hideSm: true },
              { key: "score", label: "Score", align: "right" },
              { key: "onTime", label: "On time", align: "right", hideSm: true },
              { key: "spend", label: "Spend, 12 months", align: "right", hideSm: true },
            ]}
            rows={rows.map((s) => ({
              id: s.id,
              href: `/app/suppliers/${s.id}`,
              search: `${s.name} ${s.categoryList.join(" ")} ${s.city ?? ""} ${s.country ?? ""} ${s.certifications.join(" ")}`,
              filter: { status: s.status, risk: s.risk, region: s.region ?? "" },
              sort: { name: s.name, status: s.status, risk: s.risk, score: s.score, onTime: s.onTime, spend: s.spend12m },
              cells: {
                name: (
                  <>
                    <span className="sup-list-name">
                      <Link href={`/app/suppliers/${s.id}`} className="cell-main link-quiet">
                        {s.name}
                      </Link>
                      {s.payment_hold ? <Badge tone="bad">Payment hold</Badge> : null}
                    </span>
                    <div className="cell-sub">
                      {s.categoryList.slice(0, 2).join(", ")}
                      {s.city ? `, ${s.city}` : ""}
                    </div>
                  </>
                ),
                status: <StatusBadge status={s.status} />,
                risk: <RiskBadge risk={s.risk} />,
                score: <ScoreCell score={s.score} coverage={s.coverage} />,
                onTime: s.onTime != null ? pct(s.onTime, 0) : <span className="muted">Not available</span>,
                spend: s.spend12m ? usd(s.spend12m) : <span className="muted">None</span>,
              },
            }))}
          />
        )}
      </Panel>
    </>
  );
}
