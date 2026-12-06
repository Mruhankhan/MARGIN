import "@/styles/screens/suppliers.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { listSuppliers, supplierFilterOptions, supplierScore, type SupplierFilters } from "@/server/services/suppliers";
import { listEvents } from "@/server/services/procurement";
import { can } from "@/server/services/context";
import { SCORING_FACTORS } from "@/server/domain/scoring";
import { usd, pct } from "@/shared/money";
import { PageHeader, Panel, RiskBadge, StatusBadge, Empty, Notice, Provenance, ScoreCell, Icon } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { inviteSuppliersAction } from "../actions/procurement";

export const metadata = { title: "Supplier Discovery" };

type SP = Record<string, string | undefined>;

export default async function DiscoveryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const n = (v?: string) => (v && !Number.isNaN(Number(v)) ? Number(v) : undefined);
  const filters: SupplierFilters = {
    q: sp.q,
    category: sp.category,
    region: sp.region,
    certification: sp.certification,
    risk: sp.risk,
    maxLeadTime: n(sp.maxLeadTime),
    maxMoq: n(sp.maxMoq),
    minScore: n(sp.minScore),
  };
  const results = (await listSuppliers(ctx, filters)).filter((s) => s.status !== "suspended");
  const opts = await supplierFilterOptions(ctx);
  const shortlist = (sp.shortlist ?? "").split(",").filter(Boolean);
  const compareIds = [...new Set([...(sp.compare ? sp.compare.split(",") : []), ...shortlist])].filter(Boolean).slice(0, 4);
  const all = compareIds.length ? (await listSuppliers(ctx)) : [];
  const compared = compareIds.map((id) => all.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => Boolean(s));
  const scores = Object.fromEntries(await Promise.all(compared.map(async (s) => [s.id, await supplierScore(ctx, s.id)] as const)));
  const openEvents = (await listEvents(ctx)).filter((e) => ["draft", "rfq_issued", "collecting"].includes(e.status));
  const active = Object.entries(sp).some(([k, v]) => v && !["shortlist", "compare"].includes(k));

  return (
    <>
      <PageHeader
        title="Supplier Discovery"
        sub="Search your supplier records by capability, certification, location, lead time and performance. Every fact shows where it came from."
        actions={
          <Link className="btn" href="/app/suppliers/new">
            <Icon name="plus" size={14} />
            Add a supplier
          </Link>
        }
      />

      {compared.length ? (
        <Panel
          title={shortlist.length ? "Shortlist from the Supplier Research Agent" : "Side-by-side comparison"}
          note="Scores use your organization's weights. Missing facts are shown as missing, not estimated."
          className="mb-4"
          flush
          actions={
            <Link className="btn btn-sm" href={`/app/discovery?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "compare" && k !== "shortlist") as [string, string][]).toString()}`}>
              Clear comparison
            </Link>
          }
        >
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Factor</th>
                  {compared.map((s) => (
                    <th key={s.id}>
                      <Link className="link-quiet" href={`/app/suppliers/${s.id}`}>
                        {s.name}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="strong">Overall score</td>
                  {compared.map((s) => (
                    <td key={s.id}>
                      <ScoreCell score={s.score} coverage={s.coverage} />
                    </td>
                  ))}
                </tr>
                {(Object.keys(SCORING_FACTORS) as (keyof typeof SCORING_FACTORS)[]).map((f) => (
                  <tr key={f}>
                    <td className="ink2">{SCORING_FACTORS[f]}</td>
                    {compared.map((s) => {
                      const fr = scores[s.id].factors.find((x) => x.factor === f)!;
                      return (
                        <td key={s.id}>
                          {fr.value != null ? (
                            <>
                              <span className="tnum">{Math.round(fr.value)}</span>{" "}
                            </>
                          ) : null}
                          <Provenance p={fr.provenance} source={fr.source} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr>
                  <td className="ink2">On-time delivery, last 3 periods</td>
                  {compared.map((s) => (
                    <td key={s.id} className="tnum">
                      {s.onTime != null ? pct(s.onTime, 0) : <span className="muted">Not available</span>}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="ink2">Lead time</td>
                  {compared.map((s) => (
                    <td key={s.id}>{s.lead_time_days != null ? `${s.lead_time_days} days` : <span className="muted">Not set</span>}</td>
                  ))}
                </tr>
                <tr>
                  <td className="ink2">Minimum order</td>
                  {compared.map((s) => (
                    <td key={s.id} className="tnum">{s.min_order_qty != null ? s.min_order_qty.toLocaleString("en-US") : <span className="muted">Not set</span>}</td>
                  ))}
                </tr>
                <tr>
                  <td className="ink2">Certifications</td>
                  {compared.map((s) => (
                    <td key={s.id} className="small">
                      {s.certifications.join(", ") || "None on file"}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="ink2">Risk</td>
                  {compared.map((s) => (
                    <td key={s.id}>
                      <RiskBadge risk={s.risk} />
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          {can(ctx, "sourcing.manage") ? (
            <div className="sup-panel-foot">
              {openEvents.length ? (
                <ActionForm action={inviteSuppliersAction} inline>
                  {compared.map((s) => (
                    <input key={s.id} type="hidden" name="supplierId" value={s.id} />
                  ))}
                  <label className="small" htmlFor="eventId">
                    Invite these suppliers to
                  </label>
                  <select id="eventId" className="select select-sm sup-auto" name="eventId">
                    {openEvents.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.reference}: {e.title}
                      </option>
                    ))}
                  </select>
                  <Submit size="sm">Add to invitation list</Submit>
                </ActionForm>
              ) : (
                <p className="small ink2">
                  To invite these suppliers, <Link className="link" href="/app/requests">start sourcing from a purchase request</Link>.
                </p>
              )}
            </div>
          ) : null}
        </Panel>
      ) : null}

      <div className="sup-disc-grid">
        <Panel title="Filters">
          <form method="get" className="sup-filters">
            <label className="field">
              <span className="field-label">Keywords</span>
              <input className="input" name="q" defaultValue={sp.q} placeholder="anodizing, CNC, Ohio" />
            </label>
            <label className="field">
              <span className="field-label">Category</span>
              <select className="select" name="category" defaultValue={sp.category ?? ""}>
                <option value="">Any</option>
                {opts.categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Region</span>
              <select className="select" name="region" defaultValue={sp.region ?? ""}>
                <option value="">Any</option>
                {opts.regions.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Certification</span>
              <select className="select" name="certification" defaultValue={sp.certification ?? ""}>
                <option value="">Any</option>
                {opts.certifications.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Risk</span>
              <select className="select" name="risk" defaultValue={sp.risk ?? ""}>
                <option value="">Any</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Lead time at most (days)</span>
              <input className="input" name="maxLeadTime" type="number" min="1" defaultValue={sp.maxLeadTime} />
            </label>
            <label className="field">
              <span className="field-label">Minimum order at most</span>
              <input className="input" name="maxMoq" type="number" min="0" defaultValue={sp.maxMoq} />
            </label>
            <label className="field">
              <span className="field-label">Score at least</span>
              <input className="input" name="minScore" type="number" min="0" max="100" defaultValue={sp.minScore} />
            </label>
            <div className="sup-filter-actions">
              <button type="submit" className="btn">
                Apply
              </button>
              {active ? (
                <Link className="btn btn-ghost" href="/app/discovery">
                  Reset
                </Link>
              ) : null}
            </div>
          </form>
        </Panel>

        <div className="sup-disc-main">
          <Notice tone="info" title="Searching your own records only">
            No external supplier directory is connected, so Margin does not invent new suppliers. Add prospects manually, or connect a directory in <Link className="link" href="/app/integrations">Integrations</Link>.
          </Notice>
          <Panel title={`${results.length} supplier${results.length === 1 ? "" : "s"}`} note="Select up to four to compare side by side" flush>
            {results.length === 0 ? (
              <Empty title="No suppliers match" action={<Link className="btn" href="/app/discovery">Clear filters</Link>}>
                Widen the filters, or add a prospect you already know about.
              </Empty>
            ) : (
              <form method="get">
                {Object.entries(sp)
                  .filter(([k, v]) => v && k !== "compare" && k !== "shortlist")
                  .map(([k, v]) => (
                    <input key={k} type="hidden" name={k} value={v} />
                  ))}
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th className="sup-compare-col">
                          <span className="sr-only">Compare</span>
                        </th>
                        <th>Supplier</th>
                        <th>Status</th>
                        <th className="r">Score</th>
                        <th className="r">On time</th>
                        <th className="r">Lead time</th>
                        <th className="r hide-sm">Spend, 12 months</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <input type="checkbox" className="sup-check" name="compareId" value={s.id} defaultChecked={compareIds.includes(s.id)} aria-label={`Compare ${s.name}`} />
                          </td>
                          <td>
                            <Link href={`/app/suppliers/${s.id}`} className="cell-main link-quiet">
                              {s.name}
                            </Link>
                            <div className="cell-sub">{[s.city, s.country].filter(Boolean).join(", ")}</div>
                            <p className="small ink2 sup-result-desc">{s.description}</p>
                            <div className="chip-row sup-chips">
                              {s.categoryList.map((c) => (
                                <span key={c} className="chip">
                                  {c}
                                </span>
                              ))}
                              {s.certifications.map((c) => (
                                <span key={c} className="chip">
                                  {c}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td>
                            <div className="sup-badges">
                              {shortlist.includes(s.id) ? <span className="badge" data-tone="brand">Shortlisted</span> : null}
                              <StatusBadge status={s.status} />
                              <RiskBadge risk={s.risk} />
                            </div>
                          </td>
                          <td className="r">
                            <ScoreCell score={s.score} coverage={s.coverage} />
                          </td>
                          <td className="r tnum">{s.onTime != null ? pct(s.onTime, 0) : <span className="muted">Not available</span>}</td>
                          <td className="r tnum sup-nowrap">{s.lead_time_days != null ? `${s.lead_time_days} days` : <span className="muted">Not set</span>}</td>
                          <td className="r tnum hide-sm">{s.spend12m ? usd(s.spend12m, { compact: true }) : <span className="muted">None</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="table-foot">
                  <span>Comparison uses only the facts on file.</span>
                  <button type="submit" className="btn btn-sm" formAction="/app/discovery/compare">
                    Compare selected
                  </button>
                </div>
              </form>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
