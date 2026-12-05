import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { ROLES, PERMISSIONS } from "@/server/auth/rbac";
import { llmConfigured } from "@/server/integrations/llm";
import { usd } from "@/shared/money";
import { PageHeader, Panel, Dl, Notice } from "@/components/ui";
import { ThemeToggle } from "@/components/client/shell";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const ctx = await requireCtx();
  const role = ROLES[ctx.role];
  return (
    <>
      <PageHeader title="Settings" sub="Your account, your workspace and how Meridian is running." />
      <div className="grid-2">
        <Panel title="Your account">
          <Dl
            items={[
              ["Name", ctx.name],
              ["Title", ctx.title],
              ["Email", ctx.email],
              ["Role", role?.name ?? ctx.role],
              ["Approval limit", ctx.approvalLimit ? usd(ctx.approvalLimit) : "None"],
            ]}
          />
          <p className="small ink2 mt-3">Roles and limits are changed by an administrator. Self-service profile editing is not built yet.</p>
        </Panel>
        <Panel title="Workspace">
          <Dl
            items={[
              ["Organization", ctx.orgName],
              ["Type", ctx.isDemoOrg ? "Demonstration workspace with fictional data" : "Production workspace"],
              ["Language understanding", llmConfigured() ? "Claude via the Anthropic API, with deterministic fallback" : "Deterministic rules (ANTHROPIC_API_KEY or MERIDIAN_MODEL is not set)"],
              ["Outbound email", "Sandbox outbox, nothing is delivered"],
              ["Data storage", "SQLite on this server"],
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
          <ul className="small" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
            {ctx.permissions.map((p) => (
              <li key={p}>{PERMISSIONS[p]}</li>
            ))}
          </ul>
        </Panel>
      </div>
      {ctx.isDemoOrg ? (
        <div className="mt-4">
          <Notice tone="info" title="About the demonstration workspace">
            Halden Fabrication Co. and every supplier, person, price and message in it are fictional. Supplier replies marked simulated were produced by a demo supplier model. To reset the data, an operator runs npm run db:reset on the server.
          </Notice>
        </div>
      ) : null}
    </>
  );
}
