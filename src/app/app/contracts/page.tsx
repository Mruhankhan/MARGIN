import "@/styles/screens/intel.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listContracts, upcomingMilestones } from "@/server/services/contracts";
import { can } from "@/server/services/context";
import { usd } from "@/shared/money";
import { fmtDate, daysBetween } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Icon, Badge, Empty, Tabs, statusLabel } from "@/components/ui";
import { DataTable } from "@/components/client/data-table";

export const metadata = { title: "Contract Intelligence" };

export default async function ContractsPage({ searchParams }: { searchParams: Promise<{ expiring?: string }> }) {
  const ctx = await requireCtx();
  const { expiring } = await searchParams;
  const days = expiring ? Number(expiring) || 90 : null;
  const rows = await listContracts(ctx, days ? { expiringWithin: days } : {});
  const milestones = await upcomingMilestones(ctx, 120);
  return (
    <>
      <PageHeader
        title="Contract Intelligence"
        sub="Clauses read and classified against your policy, with renewal and notice deadlines tracked so nothing renews by accident."
        actions={
          can(ctx, "contracts.manage") ? (
            <Link className="btn btn-primary" href="/app/contracts/upload" data-tour="upload-contract">
              <Icon name="upload" size={14} />
              Upload contract
            </Link>
          ) : null
        }
      />
      <Tabs
        current={days ? `/app/contracts?expiring=${days}` : "/app/contracts"}
        items={[
          { href: "/app/contracts", label: "All contracts" },
          { href: "/app/contracts?expiring=90", label: "Ending within 90 days" },
          { href: "/app/contracts?expiring=180", label: "Within 180 days" },
        ]}
      />
      <div className="grid-main-aside">
        <Panel flush tour="contracts-table">
          {rows.length === 0 ? (
            <Empty title={days ? `No contracts end within ${days} days` : "No contracts yet"} action={can(ctx, "contracts.manage") ? <Link className="btn" href="/app/contracts/upload">Upload a contract</Link> : undefined} />
          ) : (
            <DataTable
              searchPlaceholder="Search contracts"
              initialSort={{ key: "end", dir: "asc" }}
              filters={[{ key: "status", label: "Status", options: ["active", "in_review", "pending_execution", "awaiting_signature", "expired"].map((s) => ({ value: s, label: statusLabel(s) })) }]}
              columns={[
                { key: "title", label: "Contract" },
                { key: "status", label: "Status" },
                { key: "end", label: "Ends" },
                { key: "renewal", label: "Renewal", hideSm: true },
                { key: "value", label: "Value", align: "right", hideSm: true },
                { key: "issues", label: "Open issues", align: "right" },
              ]}
              rows={rows.map((c) => {
                const left = c.end_date ? daysBetween(new Date(), c.end_date) : null;
                return {
                  id: c.id,
                  href: `/app/contracts/${c.id}`,
                  search: `${c.reference} ${c.title} ${c.supplier_name ?? ""}`,
                  filter: { status: c.status },
                  sort: { title: c.title, status: c.status, end: c.end_date, renewal: c.auto_renewal ?? -1, value: c.value, issues: c.open_issues ?? 0 },
                  cells: {
                    title: (
                      <>
                        <Link className="cell-main link-quiet" href={`/app/contracts/${c.id}`}>
                          {c.title}
                        </Link>
                        <div className="cell-sub">
                          {c.reference}
                          {c.supplier_name ? `, ${c.supplier_name}` : ""}
                        </div>
                      </>
                    ),
                    status: <StatusBadge status={c.status} />,
                    end: (
                      <>
                        {c.end_date ? fmtDate(c.end_date) : <span className="muted">Not set</span>}
                        {left != null && left >= 0 && left <= 120 ? <div className="cell-sub">in {left} days</div> : null}
                      </>
                    ),
                    renewal: c.auto_renewal == null ? <span className="muted">Not stated</span> : c.auto_renewal ? <Badge tone="copper">Automatic</Badge> : <span className="ink2">Manual</span>,
                    value: c.value == null ? <span className="muted">Not stated</span> : usd(c.value),
                    issues: c.open_issues ? <Badge tone="warn">{c.open_issues}</Badge> : <span className="muted">0</span>,
                  },
                };
              })}
            />
          )}
        </Panel>
        <Panel title="Deadlines ahead" note="Next 120 days" flush>
          {milestones.length ? (
            <ul className="list-plain list-rows int-dated">
              {milestones.map((m) => (
                <li key={m.id}>
                  <span className="int-date">{fmtDate(m.due_date)}</span>
                  <div className="int-col">
                    <div className="int-dated-title">{m.title}</div>
                    <Link className="int-dated-sub" href={`/app/contracts/${m.contract_id}`}>
                      {m.supplier_name ?? m.contract_title}
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No deadlines in the next 120 days">End dates and notice deadlines from your contracts are listed here once they fall within 120 days.</Empty>
          )}
        </Panel>
      </div>
    </>
  );
}
