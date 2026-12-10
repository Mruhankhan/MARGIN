import "@/styles/screens/suppliers.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { performanceOverview } from "@/server/services/intelligence";
import { pct } from "@/shared/money";
import { PageHeader, Panel, Empty, Badge } from "@/components/ui";
import { Sparkline } from "@/components/client/charts";

export const metadata = { title: "Supplier Performance" };

export default async function PerformancePage() {
  const ctx = await requireCtx();
  const rows = await performanceOverview(ctx);
  const slipping = rows.filter((r) => (r.onTimeChange ?? 0) <= -0.03);
  return (
    <>
      <PageHeader title="Supplier Performance" sub="Delivery reliability, quality and responsiveness from your own delivery records. Sorted with the weakest on-time performance first." />
      {slipping.length ? (
        <Panel title="Slipping" note="On-time delivery down three points or more against the previous three periods" className="mb-4" flush>
          <ul className="list-plain list-rows">
            {slipping.map((r) => (
              <li key={r.supplierId} className="sup-slip">
                <div className="sup-slip-main">
                  <Link className="strong link-quiet" href={`/app/suppliers/${r.supplierId}?tab=orders`}>
                    {r.name}
                  </Link>
                  <div className="small ink2">
                    On time {pct(r.onTime, 0)}, down {Math.abs(Math.round((r.onTimeChange ?? 0) * 100))} points. {r.lateDeliveries} late of {r.deliveries} deliveries in the last 180 days
                    {r.avgDaysLate ? `, ${r.avgDaysLate.toFixed(1)} days late on average` : ""}.
                  </div>
                </div>
                <Badge tone="warn">Slipping</Badge>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <Panel flush>
        {rows.length === 0 ? (
          <Empty title="No delivery records yet">Performance appears once deliveries are recorded or imported from your ERP.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th className="r">On time, last 3 periods</th>
                  <th>Trend</th>
                  <th className="r">Change</th>
                  <th className="r hide-sm">Defect rate</th>
                  <th className="r hide-sm">Response time</th>
                  <th className="r hide-sm">Late, 180 days</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.supplierId}>
                    <td>
                      <Link className="cell-main link-quiet" href={`/app/suppliers/${r.supplierId}?tab=orders`}>
                        {r.name}
                      </Link>
                    </td>
                    <td className="r strong tnum">{r.onTime != null ? pct(r.onTime, 0) : <span className="muted">Not available</span>}</td>
                    <td>
                      <Sparkline values={r.series.map((s) => s.onTime)} label={`${r.name} on-time trend`} min={0.6} max={1} />
                    </td>
                    <td className={`r tnum ${r.onTimeChange != null && r.onTimeChange < 0 ? "neg" : r.onTimeChange ? "pos" : ""}`}>
                      {r.onTimeChange != null ? `${r.onTimeChange > 0 ? "+" : ""}${Math.round(r.onTimeChange * 100)} pts` : <span className="muted">Not available</span>}
                    </td>
                    <td className="r hide-sm tnum">{r.defectRate != null ? pct(r.defectRate, 1) : <span className="muted">Not available</span>}</td>
                    <td className="r hide-sm tnum">{r.responsiveness != null ? `${Math.round(r.responsiveness)} h` : <span className="muted">Not available</span>}</td>
                    <td className="r hide-sm tnum">
                      {r.deliveries ? `${r.lateDeliveries} of ${r.deliveries}` : <span className="muted">No deliveries</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
