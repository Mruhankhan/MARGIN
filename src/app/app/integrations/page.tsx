import { requireCtx } from "@/server/auth/session";
import { INTEGRATIONS } from "@/server/integrations/registry";
import { llmConfigured } from "@/server/integrations/llm";
import { activeEmailProvider } from "@/server/integrations/email";
import { db } from "@/server/db/client";
import { PageHeader, Panel, Badge, Notice } from "@/components/ui";

export const metadata = { title: "Integrations" };

const CATEGORY: Record<string, string> = {
  ai: "AI",
  email: "Email",
  erp: "ERP",
  accounting: "Accounting",
  esignature: "E-signature",
  documents: "Documents",
  discovery: "Supplier discovery",
};

export default async function IntegrationsPage() {
  const ctx = await requireCtx();
  const stored = new Map(db().all<{ provider: string; status: string }>("SELECT provider, status FROM integrations WHERE org_id = ?", [ctx.orgId]).map((r) => [r.provider, r.status]));
  const email = activeEmailProvider();
  const status = (provider: string, implemented: boolean): { label: string; tone: "good" | "neutral" | "warn" } => {
    if (provider === "anthropic") return llmConfigured() ? { label: "Connected", tone: "good" } : { label: "Not configured on the server", tone: "warn" };
    if (provider === "sandbox_email") return email.key === "sandbox_email" ? { label: "Active", tone: "good" } : { label: "Standby", tone: "neutral" };
    if (!implemented) return { label: "Not built yet", tone: "neutral" };
    return stored.get(provider) === "configured" ? { label: "Connected", tone: "good" } : { label: "Not configured", tone: "neutral" };
  };
  const groups = [...new Set(INTEGRATIONS.map((i) => i.category))];
  return (
    <>
      <PageHeader title="Integrations" sub="What Meridian is connected to, stated plainly. Only connectors marked Active or Connected are doing anything." />
      <div className="mb-4">
        <Notice tone="info" title="Outbound email is sandboxed">
          No email provider is connected, so every supplier message is stored in Meridian&apos;s sandbox outbox and shown in the negotiation thread. Nothing is delivered to a real inbox.
        </Notice>
      </div>
      <div className="stack">
        {groups.map((g) => (
          <Panel key={g} title={CATEGORY[g] ?? g} flush>
            <ul className="list-plain list-rows">
              {INTEGRATIONS.filter((i) => i.category === g).map((i) => {
                const s = status(i.provider, i.implemented);
                return (
                  <li key={i.provider}>
                    <div className="row-between" style={{ alignItems: "flex-start" }}>
                      <div style={{ minWidth: 0 }}>
                        <div className="strong">{i.name}</div>
                        <div className="small ink2">{i.description}</div>
                        <div className="xs muted mt-1">{i.setup}</div>
                      </div>
                      <Badge tone={s.tone}>{s.label}</Badge>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>
        ))}
      </div>
    </>
  );
}
