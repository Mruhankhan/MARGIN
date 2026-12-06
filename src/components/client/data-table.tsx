"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui";

export interface Column {
  key: string;
  label: string;
  align?: "right";
  sortable?: boolean;
  hideSm?: boolean;
}

export interface Row {
  id: string;
  cells: Record<string, ReactNode>;
  sort?: Record<string, string | number | null>;
  search?: string;
  filter?: Record<string, string>;
  href?: string;
}

export interface Filter {
  key: string;
  label: string;
  options: { value: string; label: string }[];
  /** Show as a row of segmented tabs with live counts instead of a dropdown. */
  tabs?: boolean;
}

export function DataTable({
  columns,
  rows,
  searchPlaceholder = "Search",
  filters = [],
  pageSize = 15,
  empty = "Nothing matches these filters.",
  initialSort,
  initialFilter,
  caption,
  tools,
}: {
  columns: Column[];
  rows: Row[];
  searchPlaceholder?: string;
  filters?: Filter[];
  pageSize?: number;
  empty?: ReactNode;
  initialSort?: { key: string; dir: "asc" | "desc" };
  initialFilter?: Record<string, string>;
  caption?: string;
  tools?: ReactNode;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [active, setActive] = useState<Record<string, string>>(initialFilter ?? {});
  const [sort, setSort] = useState(initialSort ?? null);
  const [page, setPage] = useState(0);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = rows.filter((r) => {
      if (needle && !(r.search ?? "").toLowerCase().includes(needle)) return false;
      for (const [k, v] of Object.entries(active)) if (v && r.filter?.[k] !== v) return false;
      return true;
    });
    if (sort) {
      const dir = sort.dir === "asc" ? 1 : -1;
      out = [...out].sort((a, b) => {
        const av = a.sort?.[sort.key];
        const bv = b.sort?.[sort.key];
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        return (typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv))) * dir;
      });
    }
    return out;
  }, [rows, q, active, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(page, pages - 1);
  const slice = shown.slice(current * pageSize, current * pageSize + pageSize);

  function toggleSort(key: string) {
    setPage(0);
    setSort((s) => (s?.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  }

  return (
    <div>
      <div className="table-tools">
        <div className="table-search">
          <Icon name="search" size={14} />
          <input
            className="input input-sm"
            type="search"
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
          />
        </div>
        {filters.map((f) =>
          f.tabs ? (
            <div key={f.key} className="seg" role="group" aria-label={f.label}>
              {[{ value: "", label: "All" }, ...f.options].map((o) => {
                const n = o.value ? rows.filter((r) => r.filter?.[f.key] === o.value).length : rows.length;
                if (o.value && n === 0) return null;
                return (
                  <button
                    key={o.value || "all"}
                    type="button"
                    aria-pressed={(active[f.key] ?? "") === o.value}
                    onClick={() => {
                      setActive((a) => ({ ...a, [f.key]: o.value }));
                      setPage(0);
                    }}
                  >
                    {o.label}
                    <span className="seg-count">{n}</span>
                  </button>
                );
              })}
            </div>
          ) : (
          <select
            key={f.key}
            className="select select-sm"
            style={{ width: "auto" }}
            aria-label={f.label}
            value={active[f.key] ?? ""}
            onChange={(e) => {
              setActive((a) => ({ ...a, [f.key]: e.target.value }));
              setPage(0);
            }}
          >
            <option value="">{f.label}: all</option>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          ),
        )}
        {(q || Object.values(active).some(Boolean)) && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setQ("");
              setActive({});
            }}
          >
            Clear filters
          </button>
        )}
        <div style={{ marginLeft: "auto" }} className="row">
          {tools}
        </div>
      </div>
      <div className="table-wrap">
        <table className="table">
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={`${c.align === "right" ? "r" : ""} ${c.hideSm ? "hide-sm" : ""}`} aria-sort={sort?.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                  {c.sortable === false ? (
                    c.label
                  ) : (
                    <button type="button" onClick={() => toggleSort(c.key)}>
                      {c.label}
                      {sort?.key === c.key ? (
                        <span aria-hidden="true" className="sort-mark">
                          <Icon name={sort.dir === "asc" ? "up" : "down"} size={12} />
                        </span>
                      ) : null}
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slice.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="table-empty">
                  {empty}
                </td>
              </tr>
            ) : (
              slice.map((r) => (
                <tr
                  key={r.id}
                  data-href={r.href}
                  onClick={(e) => {
                    if (!r.href) return;
                    const t = e.target as HTMLElement;
                    if (t.closest("a,button,input,select,label,form")) return;
                    router.push(r.href);
                  }}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={`${c.align === "right" ? "r" : ""} ${c.hideSm ? "hide-sm" : ""}`}>
                      {r.cells[c.key]}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="table-foot">
        <span>
          {shown.length === rows.length ? `${rows.length} total` : `${shown.length} of ${rows.length}`}
        </span>
        {pages > 1 && (
          <span className="row">
            <button type="button" className="btn btn-sm" disabled={current === 0} onClick={() => setPage(current - 1)}>
              Previous
            </button>
            <span className="tnum">
              Page {current + 1} of {pages}
            </span>
            <button type="button" className="btn btn-sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
              Next
            </button>
          </span>
        )}
      </div>
    </div>
  );
}
