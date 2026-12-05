"use client";

/**
 * Inline-SVG charts. Mark specs follow docs/DESIGN_SYSTEM.md: thin bars with a
 * rounded data end, 2px lines, 8px+ markers with a surface ring, hairline grids,
 * one axis, hover tooltips, and a table view for every chart.
 */
import { useId, useRef, useState, type ReactNode } from "react";

type Fmt = "usd" | "usdc" | "pct" | "num";
function fmt(v: number, f: Fmt) {
  if (f === "pct") return `${(v * 100).toFixed(1)}%`;
  if (f === "num") return v.toLocaleString("en-US");
  if (f === "usdc") return `$${v.toFixed(2)}`;
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (Math.abs(v) >= 1000) return `$${Math.round(v / 1000)}k`;
  return `$${Math.round(v)}`;
}
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

function Frame({ children, table, title }: { children: ReactNode; table: ReactNode; title: string }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure style={{ margin: 0, position: "relative" }}>
      <div className="row-between" style={{ marginBottom: 6 }}>
        <figcaption className="sr-only">{title}</figcaption>
        <span />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsTable((t) => !t)} aria-pressed={asTable}>
          {asTable ? "Show chart" : "Show table"}
        </button>
      </div>
      {asTable ? <div className="table-wrap">{table}</div> : children}
    </figure>
  );
}

function Tip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <div className="chart-tip" style={{ left: x, top: y, transform: "translate(-50%, calc(-100% - 10px))" }} role="status">
      {children}
    </div>
  );
}

/** Single-series vertical bars, e.g. monthly spend. */
export function Bars({ data, format = "usd", height = 200, title }: { data: { label: string; value: number }[]; format?: Fmt; height?: number; title: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const W = 640;
  const H = height;
  const pad = { l: 48, r: 8, t: 10, b: 26 };
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const step = iw / Math.max(1, data.length);
  const bw = Math.min(24, step * 0.6);
  // Five steps for 2.5 or 5 maxima (50k, 100k) and four for 1 or 2 (25k, 50k), so every tick is round.
  const mant = max / 10 ** Math.floor(Math.log10(max));
  const div = mant === 2.5 || mant === 5 ? 5 : 4;
  const ticks = Array.from({ length: div + 1 }, (_, i) => (i / div) * max);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const table = (
    <table className="table">
      <thead><tr><th>Period</th><th className="r">Value</th></tr></thead>
      <tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td><td className="r">{fmt(d.value, format)}</td></tr>)}</tbody>
    </table>
  );
  return (
    <Frame table={table} title={title}>
      <div ref={wrap} style={{ position: "relative" }}>
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
          {ticks.map((t) => (
            <g key={t}>
              <line className="grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">{fmt(t, format)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = pad.l + step * i + step / 2;
            const top = y(d.value);
            const h = Math.max(0, pad.t + ih - top);
            const r = Math.min(4, h);
            return (
              <g key={d.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={pad.l + step * i} y={pad.t} width={step} height={ih} fill="transparent" />
                <path
                  d={`M${cx - bw / 2},${pad.t + ih} V${top + r} Q${cx - bw / 2},${top} ${cx - bw / 2 + r},${top} H${cx + bw / 2 - r} Q${cx + bw / 2},${top} ${cx + bw / 2},${top + r} V${pad.t + ih} Z`}
                  fill="var(--series-ours)"
                  opacity={hover == null || hover === i ? 1 : 0.55}
                />
                {i % Math.ceil(data.length / 12) === 0 && (
                  <text x={cx} y={H - 8} textAnchor="middle">{d.label}</text>
                )}
              </g>
            );
          })}
          <line x1={pad.l} x2={W - pad.r} y1={pad.t + ih} y2={pad.t + ih} stroke="var(--line-strong)" />
        </svg>
        {hover != null && wrap.current && (
          <Tip x={((pad.l + step * hover + step / 2) / W) * wrap.current.clientWidth} y={(y(data[hover].value) / H) * wrap.current.clientHeight}>
            <div className="muted xs">{data[hover].label}</div>
            <div className="tnum strong">{fmt(data[hover].value, format)}</div>
          </Tip>
        )}
      </div>
    </Frame>
  );
}

/** Horizontal bars for ranked categories. Labels sit in text ink, values right-aligned. */
export function HBars({ data, format = "usd", title, max: forcedMax }: { data: { label: string; value: number; href?: string }[]; format?: Fmt; title: string; max?: number }) {
  const max = forcedMax ?? Math.max(...data.map((d) => d.value), 1);
  const table = (
    <table className="table">
      <thead><tr><th>Item</th><th className="r">Value</th></tr></thead>
      <tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td><td className="r">{fmt(d.value, format)}</td></tr>)}</tbody>
    </table>
  );
  return (
    <Frame table={table} title={title}>
      <ul className="list-plain" aria-label={title} style={{ display: "grid", gap: 10 }}>
        {data.map((d) => (
          <li key={d.label} title={`${d.label}: ${fmt(d.value, format)}`}>
            <div className="row-between small">
              {d.href ? <a className="link-quiet" href={d.href}>{d.label}</a> : <span>{d.label}</span>}
              <span className="tnum">{fmt(d.value, format)}</span>
            </div>
            <div style={{ height: 8, marginTop: 4, background: "var(--sunken)", borderRadius: 4 }}>
              <div style={{ width: `${(d.value / max) * 100}%`, height: "100%", background: "var(--series-ours)", borderRadius: "0 4px 4px 0" }} />
            </div>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

export interface CorridorPoint {
  round: number;
  party: "us" | "supplier";
  price: number;
  label?: string;
}

/**
 * The price corridor — Meridian's signature view. The band between target and
 * maximum is the authority the AI was given; the two lines show each side's
 * offers converging (or not) round by round.
 */
export function PriceCorridor({ points, target, max, baseline, title = "Price corridor" }: { points: CorridorPoint[]; target: number; max: number; baseline: number | null; title?: string }) {
  const [hover, setHover] = useState<CorridorPoint | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const clipId = useId();
  const W = 640;
  const H = 240;
  const pad = { l: 52, r: 96, t: 14, b: 28 };
  const prices = [...points.map((p) => p.price), target, max, ...(baseline != null ? [baseline] : [])];
  const lo = Math.floor((Math.min(...prices) - 0.25) * 4) / 4;
  const hi = Math.ceil((Math.max(...prices) + 0.25) * 4) / 4;
  const rounds = Math.max(3, ...points.map((p) => p.round));
  const x = (r: number) => pad.l + ((r - 1) / Math.max(1, rounds - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + ((hi - v) / (hi - lo)) * (H - pad.t - pad.b);
  // Round tick steps so the axis reads $10.50, $11.00 rather than $10.56, $11.13.
  const stepv = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100].find((s) => (hi - lo) / s <= 6) ?? (hi - lo) / 4;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / stepv - 1e-9) * stepv; v <= hi + 1e-9; v += stepv) ticks.push(Math.round(v * 100) / 100);
  const ours = points.filter((p) => p.party === "us");
  const theirs = points.filter((p) => p.party === "supplier");
  const line = (ps: CorridorPoint[]) => ps.map((p, i) => `${i ? "L" : "M"}${x(p.round)},${y(p.price)}`).join(" ");
  const table = (
    <table className="table">
      <thead><tr><th>Round</th><th>Party</th><th className="r">Unit price</th></tr></thead>
      <tbody>{points.map((p, i) => <tr key={i}><td>{p.round}</td><td>{p.party === "us" ? "Our offer" : "Supplier offer"}</td><td className="r">${p.price.toFixed(2)}</td></tr>)}</tbody>
    </table>
  );
  return (
    <Frame table={table} title={title}>
      <div className="legend" style={{ marginBottom: 6 }}>
        <span><i style={{ background: "var(--series-ours)" }} />Our offers</span>
        <span><i style={{ background: "var(--series-supplier)" }} />Supplier offers</span>
        <span><i style={{ background: "var(--forest-tint)", border: "1px solid var(--line-strong)", borderRadius: 2 }} />Authorized corridor (target to maximum)</span>
      </div>
      <div ref={wrap} style={{ position: "relative" }}>
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: target $${target.toFixed(2)}, maximum $${max.toFixed(2)}`}>
          <defs>
            <clipPath id={clipId}><rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={H - pad.t - pad.b} /></clipPath>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line className="grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">${t.toFixed(2)}</text>
            </g>
          ))}
          <rect x={pad.l} width={W - pad.l - pad.r} y={y(max)} height={y(target) - y(max)} fill="var(--forest-tint)" opacity={0.9} clipPath={`url(#${clipId})`} />
          <line x1={pad.l} x2={W - pad.r} y1={y(max)} y2={y(max)} stroke="var(--forest)" strokeDasharray="4 3" />
          <line x1={pad.l} x2={W - pad.r} y1={y(target)} y2={y(target)} stroke="var(--forest)" />
          <text x={W - pad.r + 6} y={y(max) + 4} style={{ fill: "var(--ink)" }}>Max ${max.toFixed(2)}</text>
          <text x={W - pad.r + 6} y={y(target) + 4} style={{ fill: "var(--ink)" }}>Target ${target.toFixed(2)}</text>
          {baseline != null && (
            <>
              <line x1={pad.l} x2={W - pad.r} y1={y(baseline)} y2={y(baseline)} stroke="var(--series-neutral)" strokeDasharray="2 3" />
              <text x={W - pad.r + 6} y={y(baseline) + 4}>Current ${baseline.toFixed(2)}</text>
            </>
          )}
          {Array.from({ length: rounds }, (_, i) => (
            <text key={i} x={x(i + 1)} y={H - 8} textAnchor="middle">Round {i + 1}</text>
          ))}
          <path d={line(theirs)} fill="none" stroke="var(--series-supplier)" strokeWidth={2} />
          <path d={line(ours)} fill="none" stroke="var(--series-ours)" strokeWidth={2} />
          {points.map((p, i) => (
            <g key={i} onMouseEnter={() => setHover(p)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(p)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`Round ${p.round} ${p.party === "us" ? "our offer" : "supplier offer"} $${p.price.toFixed(2)}`}>
              <circle cx={x(p.round)} cy={y(p.price)} r={12} fill="transparent" />
              <circle cx={x(p.round)} cy={y(p.price)} r={4.5} fill={p.party === "us" ? "var(--series-ours)" : "var(--series-supplier)"} stroke="var(--surface)" strokeWidth={2} />
            </g>
          ))}
        </svg>
        {hover && wrap.current && (
          <Tip x={(x(hover.round) / W) * wrap.current.clientWidth} y={(y(hover.price) / H) * wrap.current.clientHeight}>
            <div className="muted xs">Round {hover.round}, {hover.party === "us" ? "our offer" : "supplier"}</div>
            <div className="tnum strong">${hover.price.toFixed(2)} / unit</div>
          </Tip>
        )}
      </div>
    </Frame>
  );
}

/** Compact trend line without axes; the value next to it carries the number. */
export function Sparkline({ values, width = 96, height = 26, label, min, max }: { values: number[]; width?: number; height?: number; label: string; min?: number; max?: number }) {
  if (values.length < 2) return <span className="muted xs">—</span>;
  const lo = min ?? Math.min(...values);
  const hi = max ?? Math.max(...values);
  const span = hi - lo || 1;
  const pts = values.map((v, i) => [2 + (i / (values.length - 1)) * (width - 4), 3 + (1 - (v - lo) / span) * (height - 6)]);
  const last = pts[pts.length - 1];
  return (
    <svg width={width} height={height} role="img" aria-label={label} style={{ verticalAlign: "middle" }}>
      <path d={pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" ")} fill="none" stroke="var(--series-ours)" strokeWidth={1.5} />
      <circle cx={last[0]} cy={last[1]} r={2.5} fill="var(--series-ours)" />
    </svg>
  );
}
