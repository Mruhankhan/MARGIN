/** Server-safe presentational primitives. No client state here. */
import Link from "next/link";
import type { ReactNode } from "react";

type IconName =
  | "home" | "activity" | "bell" | "inbox" | "search" | "building" | "layers" | "scale" | "handshake" | "file" | "gauge"
  | "spark" | "globe" | "check" | "shield" | "plug" | "chart" | "settings" | "plus" | "alert" | "info" | "lock" | "x"
  | "menu" | "chevron" | "arrow" | "sun" | "moon" | "command" | "stop" | "user" | "upload" | "sort"
  | "logout" | "up" | "down" | "calendar" | "help" | "book" | "play" | "rotate";

const PATHS: Record<IconName, ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z" />,
  activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  bell: <path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4" />,
  inbox: <path d="M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6H3v-6z" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  building: <path d="M4 21V5l8-3v19M12 9h8v12M7 8h2M7 12h2M7 16h2M15 13h2M15 17h2M2 21h20" />,
  layers: <path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5" />,
  scale: <path d="M12 3v18M5 7h14M5 7l-3 7a4 4 0 0 0 6 0zM19 7l-3 7a4 4 0 0 0 6 0zM8 21h8" />,
  handshake: <path d="m2 12 4-5 5 2 3-2 4 1 4 4-5 6-3-2-2 2-3-2-2 1zM9 9l4 4M12 14l2 2" />,
  file: <path d="M6 2h8l5 5v15H6zM14 2v5h5M9 13h7M9 17h7" />,
  gauge: <><path d="M4 18a8 8 0 1 1 16 0" /><path d="m12 18 4-6" /></>,
  spark: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18" /></>,
  check: <path d="m4 12.5 5 5L20 6.5" />,
  shield: <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />,
  plug: <path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4" />,
  chart: <path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  alert: <path d="M12 3 2 20h20zM12 10v4M12 17v.5" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></>,
  lock: <path d="M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />,
  command: <path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z" />,
  stop: <><circle cx="12" cy="12" r="9" /><path d="M9 9h6v6H9z" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  upload: <path d="M12 16V4M6 10l6-6 6 6M4 20h16" />,
  sort: <path d="M8 4v16M8 4 4 8M8 4l4 4M16 20V4M16 20l-4-4M16 20l4-4" />,
  logout: <path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h11" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  calendar: <path d="M4 6h16v15H4zM4 10h16M8 3v5M16 3v5" />,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17.2v.1" /></>,
  book: <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20M8 7h8" />,
  play: <path d="M8 5.5v13l10-6.5z" />,
  rotate: <path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4" />,
};

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      {PATHS[name]}
    </svg>
  );
}
export type { IconName };

/** First and last initials, for avatars. */
export function initials(name: string) {
  const parts = name.trim().split(" ").filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "M";
}

/** Initials in a soft tile: periwinkle for an organization, a lavender circle for a person. */
export function Avatar({ name, person, size }: { name: string; person?: boolean; size?: "sm" }) {
  return (
    <span className={`avatar${size === "sm" ? " avatar-sm" : ""}`} data-kind={person ? "person" : undefined} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

export function PageHeader({ title, sub, crumbs, actions }: { title: ReactNode; sub?: ReactNode; crumbs?: { href: string; label: string }[]; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        {crumbs?.length ? (
          <nav className="page-crumb" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={c.href}>
                {i > 0 && " / "}
                <Link href={c.href}>{c.label}</Link>
              </span>
            ))}
          </nav>
        ) : null}
        <h1 className="page-title">{title}</h1>
        {sub ? <p className="page-sub">{sub}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}

export function Panel({ title, note, actions, children, flush, id, className, tour }: { title?: ReactNode; note?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean; id?: string; className?: string; tour?: string }) {
  return (
    <section className={`panel ${className ?? ""}`} id={id} data-tour={tour} aria-label={typeof title === "string" ? title : undefined}>
      {title || actions ? (
        <div className="panel-head">
          <div>
            {title ? <h2 className="panel-title">{title}</h2> : null}
            {note ? <div className="panel-note">{note}</div> : null}
          </div>
          {actions ? <div className="row wrap">{actions}</div> : null}
        </div>
      ) : null}
      <div className={flush ? "panel-body-flush" : "panel-body"}>{children}</div>
    </section>
  );
}

export type Tone = "good" | "warn" | "bad" | "info" | "brand" | "copper" | "neutral";

export function Badge({ tone = "neutral", children, dot = true, title }: { tone?: Tone; children: ReactNode; dot?: boolean; title?: string }) {
  return (
    <span className="badge" data-tone={tone} data-dot={dot ? undefined : "false"} title={title}>
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, Tone> = {
  // generic
  active: "good", approved: "good", preferred: "good", qualified: "info", prospect: "neutral", suspended: "bad",
  pending: "warn", rejected: "bad", superseded: "neutral", cancelled: "neutral", closed: "neutral", draft: "neutral",
  // requests / events
  submitted: "info", sourcing: "info", negotiating: "brand", awarded: "good", rfq_issued: "info", collecting: "info", evaluating: "warn",
  // negotiations
  awaiting_approval: "warn", awaiting_supplier: "info", escalated: "bad", agreed: "brand",
  // contracts
  in_review: "warn", pending_execution: "warn", awaiting_signature: "info", expiring: "warn", expired: "neutral", authorized: "good", not_requested: "neutral",
  // opportunities
  new: "copper", reviewing: "info", accepted: "brand", realized: "good", dismissed: "neutral",
  // risk
  low: "good", medium: "warn", high: "bad", unassessed: "neutral",
  // integrations
  configured: "good", not_configured: "neutral", not_built: "neutral",
  // invitations & messages
  selected: "neutral", sent: "good", responded: "brand", declined: "neutral", pending_approval: "warn", note: "neutral",
  completed: "good", blocked: "bad", needs_input: "warn", send_failed: "bad", failed: "bad", issued: "info", executed: "good", acknowledged: "brand", delivered: "good", partially_delivered: "warn", closed_short: "neutral", not_sent: "warn", processing: "info",
};

const STATUS_LABELS: Record<string, string> = {
  rfq_issued: "RFQ issued",
  awaiting_approval: "Awaiting approval",
  awaiting_supplier: "Awaiting supplier",
  in_review: "In review",
  pending_execution: "Pending execution",
  awaiting_signature: "Awaiting signature",
  not_configured: "Not configured",
  not_built: "Not built",
  pending_approval: "Pending approval",
  needs_input: "Needs input",
  unassessed: "Not assessed",
  send_failed: "Not delivered",
  not_sent: "Not sent",
};

export function statusLabel(s: string) {
  return STATUS_LABELS[s] ?? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");
}

export function StatusBadge({ status, prefix }: { status: string; prefix?: string }) {
  return <Badge tone={STATUS_TONES[status] ?? "neutral"}>{prefix ? `${prefix} ${statusLabel(status).toLowerCase()}` : statusLabel(status)}</Badge>;
}

export function RiskBadge({ risk }: { risk: string }) {
  return <Badge tone={STATUS_TONES[risk] ?? "neutral"}>{risk === "unassessed" ? "Risk not assessed" : `${statusLabel(risk)} risk`}</Badge>;
}

const PROV_LABEL: Record<string, string> = {
  verified: "Verified",
  third_party: "Third-party",
  supplier_provided: "Supplier-provided",
  ai_estimate: "AI estimate",
  missing: "Not available",
};

export function Provenance({ p, source }: { p: string | null; source?: string | null }) {
  const key = p ?? "missing";
  const icon: IconName = key === "verified" ? "check" : key === "ai_estimate" ? "spark" : key === "missing" ? "x" : "info";
  return (
    <span className="prov" data-p={key} title={source ?? undefined}>
      <Icon name={icon} size={12} />
      {PROV_LABEL[key] ?? key}
    </span>
  );
}

export function Metrics({ children, cols }: { children: ReactNode; cols?: number }) {
  return (
    <div className="metrics" style={cols ? ({ "--cols": cols } as React.CSSProperties) : undefined}>
      {children}
    </div>
  );
}

export function Metric({ label, value, foot, href, tone }: { label: string; value: ReactNode; foot?: ReactNode; href?: string; tone?: "warn" }) {
  const inner = (
    <>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      {foot ? <div className="metric-foot">{foot}</div> : null}
    </>
  );
  return href ? (
    <Link href={href} className="metric" data-tone={tone}>
      {inner}
    </Link>
  ) : (
    <div className="metric" data-tone={tone}>
      {inner}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function Notice({ tone = "info", title, children, icon }: { tone?: "info" | "warn" | "bad" | "good"; title?: ReactNode; children?: ReactNode; icon?: IconName }) {
  const i: IconName = icon ?? (tone === "bad" ? "alert" : tone === "warn" ? "alert" : tone === "good" ? "check" : "info");
  return (
    <div className="notice" data-tone={tone} role={tone === "bad" ? "alert" : undefined}>
      <Icon name={i} />
      <div>
        {title ? <div className="notice-title">{title}</div> : null}
        {children ? <div>{children}</div> : null}
      </div>
    </div>
  );
}

export function Dl({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="dl">
      {items.map(([k, v], i) => (
        <div key={i} style={{ display: "contents" }}>
          <dt>{k}</dt>
          <dd>{v ?? "Not set"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Tabs({ items, current }: { items: { href: string; label: string; count?: number }[]; current: string }) {
  return (
    <nav className="tabs" aria-label="Views">
      {items.map((t) => (
        <Link key={t.href} href={t.href} className="tab" aria-current={t.href === current ? "page" : undefined}>
          {t.label}
          {t.count != null ? <span className="muted"> {t.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

export function Meter({ value, label }: { value: number; label?: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} aria-label={label}>
      <span style={{ width: `${v * 100}%` }} />
    </div>
  );
}

export function ScoreCell({ score, coverage }: { score: number | null; coverage: number }) {
  if (score == null) return <span className="muted">No data</span>;
  return (
    <span title={`Based on ${Math.round(coverage * 100)}% of weighted factors`}>
      <span className="tnum strong">{Math.round(score)}</span>
      {coverage < 0.6 ? <span className="xs score-thin"> thin data</span> : null}
    </span>
  );
}
