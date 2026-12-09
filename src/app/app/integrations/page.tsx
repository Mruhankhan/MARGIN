import "@/styles/screens/intel.css";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { INTEGRATIONS } from "@/server/integrations/registry";
import { configuredIntegrations } from "@/server/config";
import { listConnections } from "@/server/services/mail";
import { can } from "@/server/services/context";
import { PageHeader, Panel, Badge, Notice, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/client/action-form";
import { checkRepliesAction, disconnectMailboxAction, setDefaultMailboxAction } from "../actions/integrations";
import { fmtDateTime } from "@/shared/dates";

export const metadata = { title: "Integrations" };

const CATEGORY: Record<string, string> = {
  ai: "AI",
  erp: "ERP",
  accounting: "Accounting",
  esignature: "E-signature",
  discovery: "Supplier discovery",
};

const MAIL_ERRORS: Record<string, string> = {
  cancelled: "The mailbox wasn't connected because the consent screen was closed or access was declined.",
  state: "The connection request expired or didn't match this browser. Start again from this page.",
  offline_access: "The provider didn't grant ongoing access, so Margin couldn't keep the mailbox connected. Try again and approve all requested permissions.",
  exchange: "The provider rejected the authorization. Try again; if it keeps failing, check the OAuth client settings described in the deployment guide.",
  forbidden: "Only people who can manage integrations can connect a mailbox.",
  unknown_provider: "That email provider isn't supported.",
  not_configured: "This provider isn't set up on the server yet. An operator needs to add its OAuth client credentials first.",
};

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const conf = configuredIntegrations();
  const mailboxes = await listConnections(ctx);
  const manage = can(ctx, "integrations.manage");
  const anyConnected = mailboxes.some((m) => m.status === "connected");
  const status = (provider: string, implemented: boolean): { label: string; tone: "good" | "neutral" | "warn" } => {
    if (!implemented) return { label: "Not available", tone: "neutral" };
    if (provider === "anthropic") return conf.claude ? { label: "Configured", tone: "good" } : { label: "Not configured", tone: "warn" };
    if (provider === "opencorporates") return conf.openCorporates ? { label: "Configured", tone: "good" } : { label: "Not configured", tone: "neutral" };
    return { label: "Not configured", tone: "neutral" };
  };
  const others = INTEGRATIONS.filter((i) => i.category !== "email");
  const groups = [...new Set(others.map((i) => i.category))];
  // Only trust the address if that mailbox really is connected; the query string is just a hint.
  const connectedNow = sp.mail_connected ? (await listConnections(ctx)).find((m) => m.status === "connected" && m.email_address.toLowerCase() === String(sp.mail_connected).toLowerCase())?.email_address ?? null : null;
  return (
    <>
      <PageHeader title="Integrations" sub="What Margin is connected to. A status only says Connected or Configured when it has been set up." />
      {sp.mail_connected && connectedNow ? (
        <div className="mb-4">
          <Notice tone="good" title="Mailbox connected">
            {connectedNow} can now send supplier email from Margin. Send a test RFQ to a colleague&apos;s address to confirm delivery.
          </Notice>
        </div>
      ) : null}
      {sp.mail_error ? (
        <div className="mb-4">
          <Notice tone="bad" title="The mailbox wasn't connected">
            {MAIL_ERRORS[sp.mail_error] ?? "Something went wrong while connecting the mailbox. Try again."}
          </Notice>
        </div>
      ) : null}

      <div className="stack">
        <Panel
          title="Supplier email"
          note="RFQs and negotiation messages are sent from a mailbox your organization connects. Supplier replies are matched to their thread and wait for a person to review them."
          actions={
            anyConnected && can(ctx, "negotiations.manage") ? (
              <ActionForm action={checkRepliesAction} inline>
                <Submit size="sm" variant="default" pendingText="Checking…">Check for replies</Submit>
              </ActionForm>
            ) : null
          }
        >
          {mailboxes.length ? (
            <ul className="list-plain list-rows">
              {mailboxes.map((m) => (
                <li key={m.id}>
                  <div className="int-mailbox">
                    <div className="int-col">
                      <div className="strong">{m.email_address}</div>
                      <div className="small ink2">
                        {m.provider === "gmail" ? "Gmail" : "Outlook"}, connected by {m.connected_by}
                        {m.last_sync_at ? `. Last checked ${fmtDateTime(m.last_sync_at)}` : ""}
                      </div>
                      {m.last_error ? <div className="xs mt-1 int-error">Last error: {m.last_error}</div> : null}
                    </div>
                    <div className="int-mailbox-actions">
                      {m.is_default ? <Badge tone="brand">Default sender</Badge> : null}
                      <Badge tone={m.status === "connected" ? "good" : "bad"}>{m.status === "connected" ? "Connected" : "Needs reconnecting"}</Badge>
                      {manage && m.status === "connected" && !m.is_default ? (
                        <ActionForm action={setDefaultMailboxAction} inline>
                          <input type="hidden" name="id" value={m.id} />
                          <Submit size="sm" variant="ghost">Make default</Submit>
                        </ActionForm>
                      ) : null}
                      {manage && m.status === "error" ? (
                        <Link className="btn btn-sm" href={`/app/integrations/mail/connect/${m.provider}`} prefetch={false}>Reconnect</Link>
                      ) : null}
                      {manage ? (
                        <ActionForm action={disconnectMailboxAction} inline confirm={`Disconnect ${m.email_address}? Margin will stop sending from and reading this mailbox.`}>
                          <input type="hidden" name="id" value={m.id} />
                          <Submit size="sm" variant="ghost">Disconnect</Submit>
                        </ActionForm>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No mailbox connected">
              Until one is connected, Margin won&apos;t send any supplier email. RFQs and negotiation messages stay in Margin and are marked as not sent.
            </Empty>
          )}
          {manage ? (
            <div className="int-connect">
              {conf.gmail ? <Link className="btn" href="/app/integrations/mail/connect/gmail" prefetch={false}>Connect Gmail</Link> : <span className="small muted">Gmail isn&apos;t set up on the server.</span>}
              {conf.outlook ? <Link className="btn" href="/app/integrations/mail/connect/outlook" prefetch={false}>Connect Outlook</Link> : <span className="small muted">Outlook isn&apos;t set up on the server.</span>}
            </div>
          ) : (
            <p className="small muted mt-3">Ask an administrator to connect a mailbox.</p>
          )}
          {manage ? (
            <p className="xs muted mt-3">
              Connecting a mailbox is a separate permission from signing in. Margin asks to send email and to read messages so it can find supplier replies; it stores only messages from your suppliers.
              {conf.cronSecret ? " Mailboxes are checked for replies automatically." : " Automatic reply checking isn't scheduled on this server, so use Check for replies."}
            </p>
          ) : null}
        </Panel>

        {groups.map((g) => (
          <Panel key={g} title={CATEGORY[g] ?? g} flush>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Integration</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {others
                    .filter((i) => i.category === g)
                    .map((i) => {
                      const s = status(i.provider, i.implemented);
                      return (
                        <tr key={i.provider}>
                          <td>
                            <div className="cell-main">{i.name}</div>
                            <div className="small ink2">{i.description}</div>
                            <div className="xs muted mt-1">{i.setup}</div>
                          </td>
                          <td className="int-status-cell">
                            <Badge tone={s.tone}>{s.label}</Badge>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </Panel>
        ))}
      </div>
    </>
  );
}
