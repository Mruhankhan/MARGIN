import "@/styles/screens/intel.css";
import { requireCtx } from "@/server/auth/session";
import { spendReport } from "@/server/services/intelligence";
import { periodsPerYear, usd, num } from "@/shared/money";
import { PageHeader, Panel, Metrics, Metric, StatusBadge, Empty } from "@/components/ui";
import { Bars, HBars } from "@/components/client/charts";

export const metadata = { title: "Reports" };

export default async function ReportsPage() {
  const ctx = await requireCtx();
  const r = await spendReport(ctx);
  const months = r.byMonth.map((m) => ({ label: new Date(m.label + "-01T00:00:00Z").toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }), value: m.spend }));
  return (
    <>
      <PageHeader
        title="Reports"
        sub="Spend and savings for the last twelve months, from purchase orders recorded in Margin."
        actions={
          <a className="btn" href="/app/reports/export" download>
            Download CSV
          </a>
        }
      />
      <Panel title="Spend by month">{months.length ? <Bars data={months} title="Spend by month" /> : <Empty title="No spend recorded" />}</Panel>
      <div className="int-after">
        <Metrics cols={4}>
          <Metric label="Spend, 12 months" value={usd(r.total)} />
          <Metric label="Suppliers paid" value={r.bySupplier.length} />
          <Metric label="Estimated savings, open" value={usd(r.savings.estimated)} foot="Unverified estimates" />
          <Metric label="Realized savings" value={usd(r.savings.realized)} foot={`${r.savings.realized_count} verified by an approver`} />
        </Metrics>
      </div>
      <div className="int-trio int-after">
        <Panel title="Spend by category">{r.byCategory.length ? <HBars data={r.byCategory.map((c) => ({ label: c.label, value: c.spend }))} title="Spend by category" /> : <Empty title="No spend recorded" />}</Panel>
        <Panel title="Top suppliers">{r.bySupplier.length ? <HBars data={r.bySupplier.slice(0, 8).map((c) => ({ label: c.label, value: c.spend, href: `/app/suppliers/${c.id}` }))} title="Spend by supplier" /> : <Empty title="No spend recorded" />}</Panel>
        <Panel title="Spend by department">{r.byDepartment.length ? <HBars data={r.byDepartment.map((c) => ({ label: c.label, value: c.spend }))} title="Spend by department" /> : <Empty title="No spend recorded" />}</Panel>
      </div>
      <Panel title="Negotiated prices" note="Annualized difference between the baseline price and the supplier's current offer. Not realized until an approver verifies it." className="mt-4" flush>
        {r.negotiated.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Negotiation</th>
                  <th>Status</th>
                  <th className="r">Baseline</th>
                  <th className="r">Current offer</th>
                  <th className="r">Annual volume</th>
                  <th className="r">Annual difference</th>
                </tr>
              </thead>
              <tbody>
                {r.negotiated.map((n) => {
                  const units = n.quantity * periodsPerYear(n.quantity_period);
                  const diff = n.baseline_price != null && n.supplier_price != null ? (n.baseline_price - n.supplier_price) * units : null;
                  return (
                    <tr key={n.reference}>
                      <td>
                        <div className="cell-main">{n.supplier}</div>
                        <div className="cell-sub">{n.reference}</div>
                      </td>
                      <td>
                        <StatusBadge status={n.status} />
                      </td>
                      <td className="r">{n.baseline_price != null ? usd(n.baseline_price, { cents: true }) : <span className="muted">Not set</span>}</td>
                      <td className="r">{n.supplier_price != null ? usd(n.supplier_price, { cents: true }) : <span className="muted">No offer yet</span>}</td>
                      <td className="r">{num(units)}</td>
                      <td className={`r ${diff != null && diff > 0 ? "pos" : diff != null && diff < 0 ? "neg" : ""}`}>{diff != null ? usd(diff) : <span className="muted">Not available</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No negotiated prices yet">Negotiations with a baseline price and a supplier offer are compared here.</Empty>
        )}
      </Panel>
    </>
  );
}
