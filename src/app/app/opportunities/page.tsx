import "@/styles/screens/intel.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listOpportunities } from "@/server/services/intelligence";
import { usd } from "@/shared/money";
import { relative } from "@/shared/dates";
import { PageHeader, Panel, StatusBadge, Badge, Empty, Metrics, Metric, statusLabel } from "@/components/ui";
import { DataTable } from "@/components/client/data-table";
import { ActionForm, Submit } from "@/components/client/action-form";
import { runDetectionAction } from "../actions/other";
import { KIND_LABEL } from "@/components/labels";

export const metadata = { title: "Opportunities" };

export default async function OpportunitiesPage() {
  const ctx = await requireCtx();
  const rows = await listOpportunities(ctx);
  const open = rows.filter((o) => !["dismissed", "realized"].includes(o.status));
  const est = open.reduce((a, o) => a + o.estimated_annual_savings, 0);
  const realized = rows.reduce((a, o) => a + (o.realized_savings ?? 0), 0);
  return (
    <>
      <PageHeader
        title="Opportunities"
        sub="Savings and risks found in your own purchase orders, quotations, contracts and delivery records. Every estimate shows its method and evidence."
        actions={
          <ActionForm action={runDetectionAction} inline>
            <Submit variant="default" pendingText="Analyzing…">
              Re-run analysis
            </Submit>
          </ActionForm>
        }
      />
      <Panel flush>
        {rows.length === 0 ? (
          <Empty title="No opportunities found">Run the analysis once you have purchase orders and quotations in Margin.</Empty>
        ) : (
          <DataTable
            searchPlaceholder="Search opportunities"
            initialSort={{ key: "savings", dir: "desc" }}
            filters={[
              { key: "status", label: "Status", options: ["new", "reviewing", "accepted", "realized", "dismissed"].map((s) => ({ value: s, label: statusLabel(s) })) },
              { key: "kind", label: "Type", options: Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })) },
            ]}
            columns={[
              { key: "title", label: "Opportunity" },
              { key: "kind", label: "Type", hideSm: true },
              { key: "savings", label: "Est. annual savings", align: "right" },
              { key: "confidence", label: "Confidence" },
              { key: "status", label: "Status" },
              { key: "detected", label: "Found", hideSm: true },
            ]}
            rows={rows.map((o) => ({
              id: o.id,
              href: `/app/opportunities/${o.id}`,
              search: `${o.title} ${o.description} ${o.supplier_name ?? ""}`,
              filter: { status: o.status, kind: o.kind },
              sort: { title: o.title, kind: o.kind, savings: o.estimated_annual_savings, confidence: o.confidence === "high" ? 3 : o.confidence === "medium" ? 2 : 1, status: o.status, detected: o.detected_at },
              cells: {
                title: (
                  <>
                    <Link className="cell-main link-quiet" href={`/app/opportunities/${o.id}`}>
                      {o.title}
                    </Link>
                    <div className="cell-sub">{o.supplier_name ?? ""}</div>
                  </>
                ),
                kind: KIND_LABEL[o.kind] ?? o.kind,
                savings: o.estimated_annual_savings ? usd(o.estimated_annual_savings) : <span className="muted">Risk, not savings</span>,
                confidence: <Badge tone={o.confidence === "high" ? "good" : o.confidence === "medium" ? "info" : "neutral"}>{statusLabel(o.confidence)}</Badge>,
                status: <StatusBadge status={o.status} />,
                detected: relative(o.detected_at),
              },
            }))}
          />
        )}
      </Panel>
      {rows.length ? (
        <div className="int-after">
          <Metrics cols={4}>
            <Metric label="Open opportunities" value={open.length} />
            <Metric label="Estimated annual savings" value={usd(est)} foot="Estimates, not yet realized" />
            <Metric label="Realized savings" value={usd(realized)} foot="Verified by an approver" />
            <Metric label="High confidence" value={open.filter((o) => o.confidence === "high").length} />
          </Metrics>
        </div>
      ) : null}
    </>
  );
}
