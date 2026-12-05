import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { marketIntelligence } from "@/server/services/intelligence";
import { usd, pct } from "@/shared/money";
import { fmtDate } from "@/shared/dates";
import { PageHeader, Panel, Notice, Empty } from "@/components/ui";
import { Sparkline } from "@/components/client/charts";

export const metadata = { title: "Market Intelligence" };

export default async function MarketPage() {
  const ctx = await requireCtx();
  const m = await marketIntelligence(ctx);
  const byItem = new Map<string, typeof m.quotes>();
  for (const q of m.quotes) byItem.set(q.item, [...(byItem.get(q.item) ?? []), q]);
  return (
    <>
      <PageHeader title="Market Intelligence" sub="Price movement on what you buy, from your own purchase orders and the quotations you have received." />
      <div className="mb-4">
        <Notice tone="info" title="No external market feed is connected">
          Margin does not show commodity indices or competitor prices it cannot source. Every number here comes from your workspace. Connect a data provider in <Link className="link" href="/app/integrations">Integrations</Link> to add external benchmarks.
        </Notice>
      </div>
      <Panel title="What you pay, last 12 months" note="Volume-weighted unit price by month" flush>
        {m.items.length === 0 ? (
          <Empty title="No purchase orders in the last 12 months" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="r">First price</th>
                  <th className="r">Latest price</th>
                  <th className="r">Change</th>
                  <th>Trend</th>
                  <th className="r hide-sm">Spend</th>
                  <th className="r hide-sm">Orders</th>
                </tr>
              </thead>
              <tbody>
                {m.items.map((i) => (
                  <tr key={i.item}>
                    <td>
                      <div className="cell-main">{i.item}</div>
                      <div className="cell-sub">
                        {i.category}, {fmtDate(i.first_date)} to {fmtDate(i.last_date)}
                      </div>
                    </td>
                    <td className="r">{usd(i.first_price, { cents: true })}</td>
                    <td className="r">{usd(i.last_price, { cents: true })}</td>
                    <td className={`r ${i.change > 0.005 ? "neg" : i.change < -0.005 ? "pos" : ""}`}>
                      {i.change > 0 ? "+" : ""}
                      {pct(i.change, 1)}
                    </td>
                    <td>
                      <Sparkline values={i.series.map((s) => s.price)} label={`${i.item} unit price trend`} />
                    </td>
                    <td className="r hide-sm">{usd(i.spend)}</td>
                    <td className="r hide-sm">{i.orders}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel title="Quoted prices" note="Every unit price suppliers have quoted you, lowest first" className="mt-4" flush>
        {byItem.size === 0 ? (
          <Empty title="No quotations yet" />
        ) : (
          <ul className="list-plain list-rows">
            {[...byItem.entries()].map(([item, qs]) => (
              <li key={item}>
                <div className="strong">{item}</div>
                <div className="chip-row mt-2">
                  {qs.map((q, i) => (
                    <span key={i} className="chip">
                      {q.supplier}: {usd(q.unit_price, { cents: true })}, {fmtDate(q.received_at)}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
