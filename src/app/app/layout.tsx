import "@/styles/app.css";
import { PendingButton } from "@/components/client/pending-button";
import { Flash } from "@/components/client/flash";
import "@/styles/screens/workspace.css";
import "@/styles/tour.css";
import Link from "next/link";
import { redirect } from "next/navigation";
import { membershipsFor, requireSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { getPolicy } from "@/server/services/policies";
import { unreadCount } from "@/server/services/notifications";
import { can } from "@/server/services/context";
import { llmConfigured } from "@/server/integrations/llm";
import { ROLES } from "@/server/auth/rbac";
import { Icon, initials } from "@/components/ui";
import { Wordmark } from "@/components/brand";
import { SideNav, ShellFrame, MenuButton, ThemeToggle, TopSearch, CommandPalette, type NavItem } from "@/components/client/shell";
import { selectOrganizationAction } from "../account-actions";
import { TourProvider, HelpMenu } from "@/components/client/tour";
import { tutorialProgress } from "@/server/services/tutorials";

export const dynamic = "force-dynamic";

function roleName(role: string) {
  return (ROLES as Record<string, { name: string }>)[role]?.name ?? role;
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const ctx = session.ctx;
  if (!ctx) redirect("/select-organization");
  const policy = await getPolicy(ctx.orgId);
  const count = async (sql: string) => (await db().get<{ c: number }>(sql, [ctx.orgId]))!.c;
  const pending = await count("SELECT COUNT(*) c FROM approvals WHERE org_id = ? AND status = 'pending'");
  const escalated = await count("SELECT COUNT(*) c FROM negotiations WHERE org_id = ? AND status = 'escalated'");
  const newOpps = await count("SELECT COUNT(*) c FROM opportunities WHERE org_id = ? AND status = 'new'");
  const contractIssues = await count("SELECT COUNT(*) c FROM contracts WHERE org_id = ? AND status IN ('in_review','pending_execution')");
  const unread = await unreadCount(ctx);
  const memberships = await membershipsFor(session.account.id);
  const tutorials = await tutorialProgress(ctx);
  const setupDone = Boolean((await db().get<{ done: string | null }>("SELECT onboarding_completed_at AS done FROM organizations WHERE id = ?", [ctx.orgId]))?.done);

  const groups: { label: string; items: NavItem[] }[] = [
    {
      label: "Workspace",
      items: [
        ...(setupDone ? [] : [{ href: "/app/setup", label: "Getting started", icon: "spark" } as NavItem]),
        { href: "/app", label: "Command Center", icon: "home" },
        { href: "/app/activity", label: "AI Activity", icon: "activity" },
        { href: "/app/notifications", label: "Notifications", icon: "bell", count: unread },
        { href: "/app/learn", label: "Learn Margin", icon: "book" },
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
        { href: "/app/orders", label: "Purchase Orders", icon: "file" },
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
        ...(can(ctx, "members.manage") ? [{ href: "/app/people", label: "People", icon: "user" } as NavItem] : []),
        { href: "/app/policies", label: "Policies & Permissions", icon: "shield" },
        { href: "/app/integrations", label: "Integrations", icon: "plug" },
        { href: "/app/reports", label: "Reports", icon: "chart" },
        { href: "/app/settings", label: "Settings", icon: "settings" },
      ],
    },
  ];

  return (
    <TourProvider initialProgress={tutorials}>
    <ShellFrame>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <aside className="side" id="app-sidebar">
        <Link href="/app" className="side-brand" aria-label="Margin home">
          <Wordmark size={21} />
        </Link>
        <div className="side-org">
          <span className="avatar" aria-hidden="true">
            {initials(ctx.orgName)}
          </span>
          <span className="side-org-text">
            <strong>{ctx.orgName}</strong>
            {memberships.length > 1 ? `${memberships.length} organizations` : "Workspace"}
          </span>
        </div>
        <SideNav groups={groups} />
        <div className="side-foot" data-tour="you">
          <span className="avatar" data-kind="person" aria-hidden="true">
            {initials(ctx.name)}
          </span>
          <span className="side-org-text">
            <strong>{ctx.name}</strong>
            {roleName(ctx.role)}
            {ctx.approvalLimit > 0 ? `, approves up to $${ctx.approvalLimit.toLocaleString("en-US")}` : ", no approval authority"}
          </span>
          <form action="/auth/signout" method="post" className="side-signout">
            <button type="submit" className="btn btn-ghost btn-sm btn-icon" aria-label="Sign out" title="Sign out">
              <Icon name="logout" size={14} />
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
            <CommandPalette canRun={can(ctx, "agents.run")} llm={llmConfigured() ? "Claude, with deterministic fallback" : "deterministic rules (no AI key configured)"} />
            <Link href="/app/notifications" className="btn btn-ghost btn-icon ws-bell" aria-label={`Notifications, ${unread} unread`}>
              <Icon name="bell" />
              {unread ? <span className="ws-bell-dot" /> : null}
            </Link>
            <HelpMenu />
            <ThemeToggle />
            <details className="user-menu">
              <summary className="btn btn-ghost btn-sm user-chip" aria-label="Account and organizations">
                <span className="avatar avatar-sm" data-kind="person" aria-hidden="true">
                  {initials(ctx.name)}
                </span>
                <span className="hide-sm">{ctx.name.split(" ")[0]}</span>
              </summary>
              <div className="panel user-menu-pop">
                <div className="panel-body">
                  <div className="small strong">{ctx.name}</div>
                  <div className="xs muted">{session.account.email}</div>
                  {memberships.length > 1 ? (
                    <>
                      <div className="small strong mt-3">Switch organization</div>
                      <ul className="list-plain mt-2 ws-org-list">
                        {memberships.map((m) => (
                          <li key={m.user_id}>
                            <form action={selectOrganizationAction}>
                              <input type="hidden" name="userId" value={m.user_id} />
                              <input type="hidden" name="returnTo" value="/app" />
                              <PendingButton className="btn btn-ghost user-option" disabled={m.user_id === ctx.userId}>
                                <span className="ws-org-option">
                                  <span className="strong">{m.org_name}</span>
                                  <br />
                                  <span className="xs muted">{roleName(m.role)}</span>
                                </span>
                                {m.user_id === ctx.userId ? <span className="xs muted">Current</span> : null}
                              </PendingButton>
                            </form>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                  <div className="mt-3 ws-menu-actions">
                    <Link className="btn btn-sm" href="/app/settings">
                      Settings
                    </Link>
                    <Link className="btn btn-ghost btn-sm" href="/app/learn">
                      Learn Margin
                    </Link>
                    <form action="/auth/signout" method="post">
                      <button type="submit" className="btn btn-ghost btn-sm">
                        Sign out
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            </details>
          </div>
        </header>
        <main id="main" className="content">
          {children}
        </main>
        <Flash />
      </div>
    </ShellFrame>
    </TourProvider>
  );
}
