import "@/styles/screens/workspace.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { search } from "@/server/services/intelligence";
import { PageHeader, Panel, StatusBadge, Empty } from "@/components/ui";

export const metadata = { title: "Search" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireCtx();
  const { q = "" } = await searchParams;
  const r = await search(ctx, q);
  const sections: { title: string; items: { href: string; title: string; sub: string; status: string }[] }[] = [
    { title: "Suppliers", items: r.suppliers.map((s) => ({ href: `/app/suppliers/${s.id}`, title: s.name, sub: s.city ?? "", status: s.status })) },
    { title: "Purchase requests", items: r.requests.map((s) => ({ href: `/app/requests/${s.id}`, title: s.title, sub: s.reference, status: s.status })) },
    { title: "Sourcing events", items: r.events.map((s) => ({ href: `/app/sourcing/${s.id}`, title: s.title, sub: s.reference, status: s.status })) },
    { title: "Negotiations", items: r.negotiations.map((s) => ({ href: `/app/negotiations/${s.id}`, title: s.supplier_name, sub: `${s.reference}, ${s.objective}`, status: s.status })) },
    { title: "Contracts", items: r.contracts.map((s) => ({ href: `/app/contracts/${s.id}`, title: s.title, sub: s.reference, status: s.status })) },
    { title: "Purchase orders", items: r.orders.map((s) => ({ href: `/app/orders/${s.id}`, title: `${s.po_number}: ${s.item}`, sub: s.supplier_name, status: s.status })) },
  ];
  const total = sections.reduce((a, s) => a + s.items.length, 0);
  return (
    <>
      <PageHeader title={q ? `Results for “${q}”` : "Search"} sub={q.trim().length < 2 ? "Type at least two characters in the search box." : `${total} result${total === 1 ? "" : "s"} in your workspace`} />
      <form method="get" className="row mb-4 ws-search-form" role="search">
        <input className="input" name="q" defaultValue={q} placeholder="Search suppliers, requests, negotiations, contracts" aria-label="Search" />
        <button className="btn btn-primary" type="submit">
          Search
        </button>
      </form>
      {q.trim().length >= 2 && total === 0 ? (
        <Panel>
          <Empty title="Nothing found">Try a supplier name, a reference such as PR-1004, or a contract term.</Empty>
        </Panel>
      ) : (
        <div className="stack">
          {sections
            .filter((s) => s.items.length)
            .map((s) => (
              <Panel key={s.title} title={s.title} flush>
                <ul className="list-plain list-rows">
                  {s.items.map((i) => (
                    <li key={i.href} className="row-between">
                      <div className="ws-result">
                        <Link className="strong link-quiet" href={i.href}>
                          {i.title}
                        </Link>
                        <div className="small ink2">{i.sub}</div>
                      </div>
                      <StatusBadge status={i.status} />
                    </li>
                  ))}
                </ul>
              </Panel>
            ))}
        </div>
      )}
    </>
  );
}
