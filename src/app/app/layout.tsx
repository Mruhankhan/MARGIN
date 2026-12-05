import "@/styles/app.css";
import Link from "next/link";
import { requireCtx, demoUsers } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { getPolicy } from "@/server/services/policies";
import { unreadCount } from "@/server/services/notifications";
import { can } from "@/server/services/context";
import { llmConfigured } from "@/server/integrations/llm";
import { ROLES } from "@/server/auth/rbac";
import { Icon } from "@/components/ui";
import { Wordmark } from "@/components/brand";
import { SideNav, ShellFrame, MenuButton, ThemeToggle, TopSearch, CommandPalette, type NavItem } from "@/components/client/shell";
import { signOutAction, switchUserAction } from "./actions/other";

export const dynamic = "force-dynamic";

function roleName(role: string) {
  return (ROLES as Record<string, { name: string }>)[role]?.name ?? role;
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const policy = getPolicy(ctx.orgId);
  const count = (sql: string) => db().get<{ c: number }>(sql, [ctx.orgId])!.c;
  const pending = count("SELECT COUNT(*) c FROM approvals WHERE org_id = ? AND status = 'pending'");
  const escalated = count("SELECT COUNT(*) c FROM negotiations WHERE org_id = ? AND status = 'escalated'");
  const newOpps = count("SELECT COUNT(*) c FROM opportunities WHERE org_id = ? AND status = 'new'");
  const contractIssues = count("SELECT COUNT(*) c FROM contracts WHERE org_id = ? AND status IN ('in_review','pending_execution')");
  const unread = unreadCount(ctx);
  const users = ctx.isDemoOrg ? demoUsers(ctx.orgId) : [];

  const groups: { label: string; items: NavItem[] }[] = [
    {
      label: "Workspace",
      items: [
        { href: "/app", label: "Command Center", icon: "home" },
        { href: "/app/activity", label: "AI Activity", icon: "activity" },
        { href: "/app/notifications", label: "Notifications", icon: "bell", count: unread },
      ],
    },
    {
      label: "Procurement",
      items: [
        { href: "/app/requests", label: "Purchase Requests", icon: "inbox" },
        { href: "/app/discovery", label: "Supplier Discovery", icon: "search" },
        { href: "/app/suppliers", label: "Suppliers", icon: "building" },
        { href: "/app/sourcing", label: "Sourcing Events", icon: "layers" },
        { href: "/app/comparisons", label: "Proposal Comparison", icon: "scale" },
        { href: "/app/negotiations", label: "Negotiations", icon: "handshake", count: escalated, tone: "warn" },
      ],
    },
    {
      label: "Commercial intelligence",
      items: [
        { href: "/app/contracts", label: "Contract Intelligence", icon: "file", count: contractIssues },
        { href: "/app/performance", label: "Supplier Performance", icon: "gauge" },
        { href: "/app/opportunities", label: "Opportunities", icon: "spark", count: newOpps },
        { href: "/app/market", label: "Market Intelligence", icon: "globe" },
      ],
    },
    {
      label: "Administration",
      items: [
        { href: "/app/approvals", label: "Approval Center", icon: "check", count: pending, tone: "warn" },
        { href: "/app/policies", label: "Policies & Permissions", icon: "shield" },
        { href: "/app/integrations", label: "Integrations", icon: "plug" },
        { href: "/app/reports", label: "Reports", icon: "chart" },
        { href: "/app/settings", label: "Settings", icon: "settings" },
      ],
    },
  ];

  return (
    <ShellFrame>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <aside className="side">
        <Link href="/app" className="side-brand" aria-label="Meridian home">
          <Wordmark size={21} />
        </Link>
        <div className="side-org">
          <strong>{ctx.orgName}</strong>
          {ctx.isDemoOrg ? "Demonstration workspace" : "Workspace"}
        </div>
        <SideNav groups={groups} />
        <div style={{ marginTop: "auto" }} className="side-org">
          <strong>{ctx.name}</strong>
          {roleName(ctx.role)}
          {ctx.approvalLimit > 0 ? `, approves up to $${ctx.approvalLimit.toLocaleString("en-US")}` : ", no approval authority"}
          <form action={signOutAction} className="mt-2">
            <button type="submit" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0 }}>
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <MenuButton />
          <TopSearch />
          <div className="topbar-right">
            {policy.emergencyStop ? (
              <Link href="/app/policies" className="estop-flag">
                Emergency stop on
              </Link>
            ) : null}
            {ctx.isDemoOrg ? (
              <span className="demo-flag hide-sm" title="Every company, person, price and message in this workspace is fictional.">
                Illustrative demo data
              </span>
            ) : null}
            <CommandPalette canRun={can(ctx, "agents.run")} llm={llmConfigured() ? "Claude, with deterministic fallback" : "deterministic rules (no AI key configured)"} />
            <Link href="/app/notifications" className="btn btn-ghost btn-icon" aria-label={`Notifications, ${unread} unread`} style={{ position: "relative" }}>
              <Icon name="bell" />
              {unread ? <span style={{ position: "absolute", top: 6, right: 6, width: 7, height: 7, borderRadius: 4, background: "var(--copper)" }} /> : null}
            </Link>
            <ThemeToggle />
            {users.length ? (
              <details className="user-menu">
                <summary className="btn btn-ghost btn-sm" aria-label="Switch demo user">
                  <Icon name="user" size={14} />
                  <span className="hide-sm">{ctx.name.split(" ")[0]}</span>
                </summary>
                <div className="panel user-menu-pop">
                  <div className="panel-body">
                    <div className="small strong">Act as another demo user</div>
                    <p className="xs muted mt-1">Use this to test approvals and segregation of duties. Available only in the demonstration workspace.</p>
                    <ul className="list-plain mt-3" style={{ display: "grid", gap: 4 }}>
                      {users.map((u) => (
                        <li key={u.id}>
                          <form action={switchUserAction}>
                            <input type="hidden" name="userId" value={u.id} />
                            <button type="submit" className="btn btn-ghost user-option" disabled={u.id === ctx.userId}>
                              <span style={{ textAlign: "left" }}>
                                <span className="strong">{u.name}</span>
                                <br />
                                <span className="xs muted">
                                  {roleName(u.role)}
                                  {u.approval_limit ? `, up to $${u.approval_limit.toLocaleString("en-US")}` : ""}
                                </span>
                              </span>
                              {u.id === ctx.userId ? <span className="xs muted">Current</span> : null}
                            </button>
                          </form>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </details>
            ) : null}
          </div>
        </header>
        <main id="main" className="content">
          {children}
        </main>
      </div>
    </ShellFrame>
  );
}
