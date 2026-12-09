import "@/styles/screens/workspace.css";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { ROLES, PERMISSIONS } from "@/server/auth/rbac";
import { llmConfigured } from "@/server/integrations/llm";
import { usd } from "@/shared/money";
import { PageHeader, Panel, Dl } from "@/components/ui";
import { ThemeToggle } from "@/components/client/shell";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const session = await requireSession();
  if (!session.ctx) redirect("/select-organization");
  const ctx = session.ctx;
  const role = ROLES[ctx.role];
  const mailbox = await db().get<{ provider: string; email_address: string; status: string }>(
    "SELECT provider, email_address, status FROM mail_connections WHERE org_id = ? AND is_default = 1 AND status <> 'disconnected'",
    [ctx.orgId],
  );
  return (
    <>
      <PageHeader title="Settings" sub="Your account, your workspace and how Margin is running." />
      <div className="grid-2">
        <Panel title="Your account">
          <Dl
            items={[
              ["Name", ctx.name],
              ["Title", ctx.title ?? "Not set"],
              ["Email", ctx.email],
              ["Sign-in", `Google (${session.account.email})`],
              ["Role", role?.name ?? ctx.role],
              ["Approval limit", ctx.approvalLimit ? usd(ctx.approvalLimit) : "None"],
            ]}
          />
          <p className="small ink2 mt-3">Your name and email come from your Google account. Roles and approval limits are changed by another administrator on the People page.</p>
        </Panel>
        <Panel title="Workspace">
          <Dl
            items={[
              ["Organization", ctx.orgName],
              ["Language understanding", llmConfigured() ? "Claude via the Anthropic API, with deterministic fallback" : "Deterministic rules (ANTHROPIC_API_KEY or MARGIN_MODEL is not set)"],
              ["Supplier email", mailbox ? `${mailbox.provider === "gmail" ? "Gmail" : "Outlook"} mailbox ${mailbox.email_address}${mailbox.status === "error" ? " (needs reconnecting)" : ""}` : "No mailbox connected: messages to suppliers are not sent"],
              ["Data storage", "PostgreSQL"],
            ]}
          />
          <p className="small ink2 mt-3">
            Connectors are listed in <Link className="link" href="/app/integrations">Integrations</Link>; commercial rules in <Link className="link" href="/app/policies">Policies</Link>.
          </p>
        </Panel>
        <Panel title="Appearance">
          <div className="row-between">
            <span>Light or dark theme. Saved in this browser.</span>
            <ThemeToggle />
          </div>
        </Panel>
        <Panel title="What your role can do">
          <ul className="small ws-perms">
            {ctx.permissions.map((p) => (
              <li key={p}>{PERMISSIONS[p]}</li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
