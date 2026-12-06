import "@/styles/screens/sourcing.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listEvents, compareEvent } from "@/server/services/procurement";
import { usd } from "@/shared/money";
import { PageHeader, Panel, StatusBadge, Empty } from "@/components/ui";

export const metadata = { title: "Proposal Comparison" };

export default async function ComparisonsPage() {
  const ctx = await requireCtx();
  const events = (await listEvents(ctx)).filter((e) => e.responses > 0);
  const rows = await Promise.all(
    events.map(async (e) => {
      const c = await compareEvent(ctx, e.id);
      const top = c.rows.find((r) => r.rank === 1);
      return { e, c, top };
    }),
  );
  return (
    <>
      <PageHeader title="Proposal Comparison" sub="Every proposal normalized to landed cost for the full quantity, scored on the same weights, with missing information called out." />
      <Panel flush tour="comparisons">
        {rows.length === 0 ? (
          <Empty title="No proposals to compare" action={<Link href="/app/sourcing" className="btn">Go to sourcing events</Link>}>
            Record supplier proposals on a sourcing event and they will be compared here.
          </Empty>
        ) : (
          <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Sourcing event</th>
                <th>Status</th>
                <th className="r">Proposals</th>
                <th>Ranked first</th>
                <th className="r">Lowest landed cost</th>
                <th className="r hide-sm">Issues</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ e, c, top }) => {
                const lowest = Math.min(...c.rows.map((r) => r.landedCost ?? Infinity));
                return (
                  <tr key={e.id}>
                    <td>
                      <Link className="cell-main link-quiet" href={`/app/comparisons/${e.id}`}>
                        {e.title}
                      </Link>
                      <div className="cell-sub">{e.reference}</div>
                    </td>
                    <td>
                      <StatusBadge status={e.status} />
                    </td>
                    <td className="r">{c.rows.length}</td>
                    <td>{top?.supplierName ?? <span className="src-none">Not ranked</span>}</td>
                    <td className="r">{Number.isFinite(lowest) ? usd(lowest) : <span className="src-none">Incomplete</span>}</td>
                    <td className="r hide-sm">{c.rows.reduce((a, r) => a + r.issues.length, 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </Panel>
    </>
  );
}
