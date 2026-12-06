import "@/styles/screens/intel.css";
import Link from "next/link";
import { Fragment } from "react";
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
      <Panel title="What you pay, last 12 months" note="Volume-weighted unit price by month" flush>
        {m.items.length === 0 ? (
          <Empty title="No purchase orders in the last 12 months">Each item you buy is listed here with its unit price trend, from your purchase orders.</Empty>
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
          <Empty title="No quotations yet">Unit prices from the quotations suppliers send you are listed here, lowest first.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Supplier</th>
                  <th className="r">Unit price</th>
                  <th className="r">Received</th>
                </tr>
              </thead>
              <tbody>
                {[...byItem.entries()].map(([item, qs]) => (
                  <Fragment key={item}>
                    {qs.map((q, i) => (
                      <tr key={i} className={i === 0 ? "int-group-start" : undefined}>
                        <td>{i === 0 ? <span className="cell-main">{item}</span> : null}</td>
                        <td>{q.supplier}</td>
                        <td className="r">{usd(q.unit_price, { cents: true })}</td>
                        <td className="r">{fmtDate(q.received_at)}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <div className="int-after">
        <Notice tone="info" title="No external market feed is connected">
          Margin does not show commodity indices or competitor prices it cannot source. Every number here comes from your workspace. Connect a data provider in <Link className="link" href="/app/integrations">Integrations</Link> to add external benchmarks.
        </Notice>
      </div>
    </>
  );
}
