import { db, json } from "@/server/db/client";
import { newId } from "@/shared/ids";
import { decryptToken, encryptToken } from "@/server/security/crypto";
import { MAIL_PROVIDERS, ProviderError, type MailProviderKey, type TokenSet } from "@/server/integrations/mail/providers";
import { scanUntrustedText, senderVerified } from "@/server/domain/security";
import { log } from "@/server/log";
import { assertCan, NotFoundError, ValidationError, type Ctx } from "./context";
import { recordAudit } from "./audit";
import { notifyPermission } from "./notifications";

export interface ConnectionRow {
  id: string;
  org_id: string;
  user_id: string;
  provider: MailProviderKey;
  email_address: string;
  access_token_enc: string | null;
  refresh_token_enc: string | null;
  token_expires_at: string | null;
  scopes: string;
  status: "connected" | "error" | "disconnected";
  is_default: number;
  last_sync_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export type SendOutcome =
  | { ok: true; connectionId: string; from: string; messageId: string; threadId: string | null }
  | { ok: false; connectionId: string | null; reason: string };

export async function listConnections(ctx: Ctx) {
  return db().all<Omit<ConnectionRow, "access_token_enc" | "refresh_token_enc"> & { connected_by: string }>(
    `SELECT c.id, c.org_id, c.user_id, c.provider, c.email_address, c.token_expires_at, c.scopes, c.status, c.is_default, c.last_sync_at, c.last_error, c.created_at, c.updated_at, u.name AS connected_by
     FROM mail_connections c JOIN users u ON u.id = c.user_id WHERE c.org_id = ? AND c.status <> 'disconnected' ORDER BY c.is_default DESC, c.created_at`,
    [ctx.orgId],
  );
}

/** Stores a newly authorized mailbox. Tokens are encrypted with TOKEN_ENCRYPTION_KEY, bound to the connection id. */
export async function saveConnection(ctx: Ctx, provider: MailProviderKey, email: string, tokens: TokenSet): Promise<string> {
  assertCan(ctx, "integrations.manage");
  if (!tokens.refreshToken) throw new ValidationError("The provider did not grant offline access, so Margin couldn't keep the mailbox connected. Try connecting again.");
  const now = new Date().toISOString();
  return db().tx(async () => {
    const existing = await db().get<{ id: string }>("SELECT id FROM mail_connections WHERE org_id = ? AND provider = ? AND lower(email_address) = lower(?)", [ctx.orgId, provider, email]);
    const id = existing?.id ?? newId("mbx");
    const hasDefault = await db().get("SELECT 1 FROM mail_connections WHERE org_id = ? AND is_default = 1 AND status <> 'disconnected' AND id <> ?", [ctx.orgId, id]);
    const enc = [encryptToken(tokens.accessToken, id), encryptToken(tokens.refreshToken!, id)];
    if (existing) {
      await db().run(
        "UPDATE mail_connections SET user_id = ?, access_token_enc = ?, refresh_token_enc = ?, token_expires_at = ?, scopes = ?, status = 'connected', is_default = ?, last_error = NULL, updated_at = ? WHERE id = ?",
        [ctx.userId, enc[0], enc[1], tokens.expiresAt, tokens.scope, hasDefault ? 0 : 1, now, id],
      );
    } else {
      await db().run(
        `INSERT INTO mail_connections (id, org_id, user_id, provider, email_address, access_token_enc, refresh_token_enc, token_expires_at, scopes, status, is_default, last_sync_at, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, ctx.orgId, ctx.userId, provider, email, enc[0], enc[1], tokens.expiresAt, tokens.scope, "connected", hasDefault ? 0 : 1, now, now, now],
      );
    }
    await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "integration.mailbox_connected", entityType: "mail_connection", entityId: id, authorization: "permission:integrations.manage; provider consent", result: "success", detail: { provider, email } });
    return id;
  });
}

export async function disconnectMailbox(ctx: Ctx, id: string) {
  assertCan(ctx, "integrations.manage");
  const r = await db().run(
    "UPDATE mail_connections SET status = 'disconnected', is_default = 0, access_token_enc = NULL, refresh_token_enc = NULL, updated_at = ? WHERE org_id = ? AND id = ? AND status <> 'disconnected'",
    [new Date().toISOString(), ctx.orgId, id],
  );
  if (!r.changes) throw new NotFoundError("Mailbox");
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "integration.mailbox_disconnected", entityType: "mail_connection", entityId: id, authorization: "permission:integrations.manage", result: "success" });
}

export async function setDefaultMailbox(ctx: Ctx, id: string) {
  assertCan(ctx, "integrations.manage");
  await db().tx(async () => {
    const c = await db().get("SELECT 1 FROM mail_connections WHERE org_id = ? AND id = ? AND status = 'connected'", [ctx.orgId, id]);
    if (!c) throw new NotFoundError("Connected mailbox");
    await db().run("UPDATE mail_connections SET is_default = 0 WHERE org_id = ?", [ctx.orgId]);
    await db().run("UPDATE mail_connections SET is_default = 1 WHERE org_id = ? AND id = ?", [ctx.orgId, id]);
  });
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "integration.mailbox_default_set", entityType: "mail_connection", entityId: id, authorization: "permission:integrations.manage", result: "success" });
}

async function markError(c: ConnectionRow, message: string, reconnect: boolean) {
  await db().run("UPDATE mail_connections SET status = ?, last_error = ?, updated_at = ? WHERE id = ?", [reconnect ? "error" : c.status, message.slice(0, 500), new Date().toISOString(), c.id]);
  if (reconnect) {
    await notifyPermission(c.org_id, "integrations.manage", { severity: "warning", title: `Mailbox ${c.email_address} needs reconnecting`, body: message, link: "/app/integrations" });
  }
}

/** A valid access token, refreshing it when it expires within a minute. */
async function accessToken(c: ConnectionRow): Promise<string> {
  if (!c.access_token_enc || !c.refresh_token_enc) throw new ProviderError("This mailbox is disconnected.", undefined, true);
  if (c.token_expires_at && new Date(c.token_expires_at).getTime() > Date.now() + 60_000) return decryptToken(c.access_token_enc, c.id);
  const provider = MAIL_PROVIDERS[c.provider];
  const t = await provider.refresh(decryptToken(c.refresh_token_enc, c.id));
  await db().run("UPDATE mail_connections SET access_token_enc = ?, refresh_token_enc = ?, token_expires_at = ?, status = 'connected', last_error = NULL, updated_at = ? WHERE id = ?", [
    encryptToken(t.accessToken, c.id),
    encryptToken(t.refreshToken ?? decryptToken(c.refresh_token_enc, c.id), c.id),
    t.expiresAt,
    new Date().toISOString(),
    c.id,
  ]);
  return t.accessToken;
}

async function defaultConnection(orgId: string, preferId?: string | null): Promise<ConnectionRow | undefined> {
  if (preferId) {
    const c = await db().get<ConnectionRow>("SELECT * FROM mail_connections WHERE org_id = ? AND id = ? AND status = 'connected'", [orgId, preferId]);
    if (c) return c;
  }
  return db().get<ConnectionRow>("SELECT * FROM mail_connections WHERE org_id = ? AND is_default = 1 AND status = 'connected'", [orgId]);
}

/**
 * Sends one email from the organization's mailbox. Never throws for delivery problems:
 * the outcome says exactly what happened so callers can record it honestly.
 */
export async function sendEmail(orgId: string, mail: { to: string | null; subject: string; body: string; threadId?: string | null; connectionId?: string | null }): Promise<SendOutcome> {
  const c = await defaultConnection(orgId, mail.connectionId);
  if (!c) return { ok: false, connectionId: null, reason: "No mailbox is connected, so nothing was sent. Connect Gmail or Outlook under Integrations." };
  if (!mail.to || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(mail.to)) return { ok: false, connectionId: c.id, reason: "There is no valid email address to send to. Add a contact email for this supplier." };
  try {
    const token = await accessToken(c);
    const out = await MAIL_PROVIDERS[c.provider].send(token, { from: c.email_address, to: mail.to, subject: mail.subject, body: mail.body, threadId: mail.threadId && c.provider === "gmail" ? mail.threadId : null });
    return { ok: true, connectionId: c.id, from: c.email_address, messageId: out.messageId, threadId: out.threadId };
  } catch (err) {
    const pe = err instanceof ProviderError ? err : new ProviderError(err instanceof Error ? err.message : String(err));
    log.warn("email send failed", { orgId, connectionId: c.id, provider: c.provider, reason: pe.message, status: pe.status });
    await markError(c, pe.message, pe.reconnect);
    return { ok: false, connectionId: c.id, reason: `${MAIL_PROVIDERS[c.provider].label} did not accept the message: ${pe.message}` };
  }
}

export async function sendInvitationEmail(ctx: Ctx, p: { to: string; link: string; expiresAt: string }): Promise<{ ok: true; from: string } | { ok: false; reason: string }> {
  const body = [
    `${ctx.name} invited you to join ${ctx.orgName} on Margin.`,
    "",
    `Accept the invitation: ${p.link}`,
    "",
    `Sign in with the Google account for ${p.to}. The link works once and expires on ${new Date(p.expiresAt).toUTCString()}.`,
    "If you weren't expecting this, you can ignore this email.",
  ].join("\n");
  const r = await sendEmail(ctx.orgId, { to: p.to, subject: `${ctx.name} invited you to ${ctx.orgName} on Margin`, body });
  await recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "member.invitation_email", entityType: "invitation", entityId: null, authorization: "permission:members.manage", result: r.ok ? "sent" : "not_sent", detail: r.ok ? { to: p.to, from: r.from } : { to: p.to, reason: r.reason } });
  return r.ok ? { ok: true, from: r.from } : { ok: false, reason: r.reason };
}

// ---------------------------------------------------------------- Inbound

function addressOf(from: string): string {
  const m = /<([^>]+)>/.exec(from);
  return (m ? m[1] : from).trim().toLowerCase();
}

interface Association {
  supplierId: string | null;
  entityType: "negotiation" | "sourcing_event" | null;
  entityId: string | null;
}

/** Matches an incoming email to a thread we started, or to a supplier by contact address or domain. */
async function associate(orgId: string, mail: { providerThreadId: string | null; from: string; subject: string }): Promise<Association> {
  if (mail.providerThreadId) {
    const neg = await db().get<{ id: string; supplier_id: string }>(
      "SELECT n.id, n.supplier_id FROM negotiations n WHERE n.org_id = ? AND (n.thread_id = ? OR EXISTS (SELECT 1 FROM negotiation_messages m WHERE m.org_id = n.org_id AND m.negotiation_id = n.id AND m.provider_thread_id = ?))",
      [orgId, mail.providerThreadId, mail.providerThreadId],
    );
    if (neg) return { supplierId: neg.supplier_id, entityType: "negotiation", entityId: neg.id };
    const inv = await db().get<{ event_id: string; supplier_id: string }>("SELECT event_id, supplier_id FROM supplier_invitations WHERE org_id = ? AND provider_thread_id = ?", [orgId, mail.providerThreadId]);
    if (inv) return { supplierId: inv.supplier_id, entityType: "sourcing_event", entityId: inv.event_id };
  }
  const address = addressOf(mail.from);
  const domain = address.split("@")[1] ?? "";
  const supplier =
    (await db().get<{ supplier_id: string }>("SELECT supplier_id FROM supplier_contacts WHERE org_id = ? AND lower(email) = ? LIMIT 1", [orgId, address])) ??
    (domain
      ? await db().get<{ supplier_id: string }>(
          "SELECT id AS supplier_id FROM suppliers WHERE org_id = ? AND archived_at IS NULL AND website IS NOT NULL AND lower(regexp_replace(regexp_replace(website, '^https?://(www\\.)?', ''), '/.*$', '')) = ? LIMIT 1",
          [orgId, domain],
        )
      : undefined);
  const ref = /\b(NEG-\d+|SE-\d+)\b/.exec(mail.subject)?.[1];
  if (ref && supplier) {
    const table = ref.startsWith("NEG") ? "negotiations" : "sourcing_events";
    const hit = await db().get<{ id: string }>(
      table === "negotiations" ? "SELECT id FROM negotiations WHERE org_id = ? AND reference = ? AND supplier_id = ?" : "SELECT e.id FROM sourcing_events e JOIN supplier_invitations i ON i.event_id = e.id WHERE e.org_id = ? AND e.reference = ? AND i.supplier_id = ?",
      [orgId, ref, supplier.supplier_id],
    );
    if (hit) return { supplierId: supplier.supplier_id, entityType: table === "negotiations" ? "negotiation" : "sourcing_event", entityId: hit.id };
  }
  return { supplierId: supplier?.supplier_id ?? null, entityType: null, entityId: null };
}

/**
 * Pulls new inbox messages from one mailbox and stores those from known suppliers.
 * Supplier text is scanned and stored as untrusted data; nothing in it is acted on
 * automatically. A person reviews it and records any price or terms.
 */
export async function syncMailbox(c: ConnectionRow): Promise<{ fetched: number; stored: number; error?: string }> {
  const started = new Date();
  try {
    const token = await accessToken(c);
    const since = new Date(new Date(c.last_sync_at ?? c.created_at).getTime() - 5 * 60_000);
    const messages = await MAIL_PROVIDERS[c.provider].listInbox(token, since, 50);
    let stored = 0;
    for (const m of messages) {
      const from = addressOf(m.from);
      if (from === c.email_address.toLowerCase()) continue;
      const a = await associate(c.org_id, m);
      if (!a.supplierId) continue; // Only supplier mail is kept; other inbox mail is never stored.
      const s = (await db().get<{ website: string | null; name: string }>("SELECT website, name FROM suppliers WHERE org_id = ? AND id = ?", [c.org_id, a.supplierId]))!;
      const verified = (await db().all<{ email: string }>("SELECT email FROM supplier_contacts WHERE org_id = ? AND supplier_id = ? AND verified = 1 AND email IS NOT NULL", [c.org_id, a.supplierId])).map((r) => r.email);
      const flags = scanUntrustedText(`${m.subject}\n${m.body}`);
      const ok = senderVerified(from, s.website, verified);
      if (!ok) flags.push({ code: "unverified_sender", message: `Sender ${from} does not match a verified contact or the supplier's domain.` });
      const id = newId("inb");
      const r = await db().run(
        `INSERT INTO inbound_emails (id, org_id, connection_id, provider_message_id, provider_thread_id, from_address, subject, body, received_at, entity_type, entity_id, supplier_id, sender_verified, security_flags, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (connection_id, provider_message_id) DO NOTHING`,
        [id, c.org_id, c.id, m.providerMessageId, m.providerThreadId, from, m.subject.slice(0, 500), m.body, m.receivedAt, a.entityType, a.entityId, a.supplierId, ok ? 1 : 0, json.str(flags), new Date().toISOString()],
      );
      if (!r.changes) continue;
      stored++;
      await notifyPermission(c.org_id, "negotiations.manage", {
        severity: flags.length ? "warning" : "info",
        title: `Email from ${s.name}`,
        body: `${m.subject || "(no subject)"}${flags.length ? ` Flagged: ${flags.map((f) => f.code.replace(/_/g, " ")).join(", ")}.` : ""}`,
        link: a.entityType === "negotiation" ? `/app/negotiations/${a.entityId}` : a.entityType === "sourcing_event" ? `/app/sourcing/${a.entityId}` : `/app/suppliers/${a.supplierId}`,
      });
    }
    await db().run("UPDATE mail_connections SET last_sync_at = ?, last_error = NULL, status = 'connected', updated_at = ? WHERE id = ?", [started.toISOString(), started.toISOString(), c.id]);
    return { fetched: messages.length, stored };
  } catch (err) {
    const pe = err instanceof ProviderError ? err : new ProviderError(err instanceof Error ? err.message : String(err));
    log.warn("mailbox sync failed", { connectionId: c.id, provider: c.provider, reason: pe.message });
    await markError(c, pe.message, pe.reconnect);
    return { fetched: 0, stored: 0, error: pe.message };
  }
}

/** Manual "check for replies" for the organization's mailboxes. */
export async function checkReplies(ctx: Ctx) {
  assertCan(ctx, "negotiations.manage");
  const conns = await db().all<ConnectionRow>("SELECT * FROM mail_connections WHERE org_id = ? AND status = 'connected'", [ctx.orgId]);
  if (!conns.length) throw new ValidationError("No mailbox is connected. Connect Gmail or Outlook under Integrations to receive supplier replies.");
  let stored = 0;
  const errors: string[] = [];
  for (const c of conns) {
    const r = await syncMailbox(c);
    stored += r.stored;
    if (r.error) errors.push(`${c.email_address}: ${r.error}`);
  }
  return { stored, errors };
}

/** Cron entry point: every connected mailbox in every organization. */
export async function syncAllMailboxes() {
  const conns = await db().all<ConnectionRow>("SELECT * FROM mail_connections WHERE status = 'connected' ORDER BY last_sync_at NULLS FIRST LIMIT 200");
  const results = [];
  for (const c of conns) results.push({ id: c.id, ...(await syncMailbox(c)) });
  return results;
}

export interface InboundRow {
  id: string;
  from_address: string;
  subject: string;
  body: string;
  received_at: string;
  entity_type: string | null;
  entity_id: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  sender_verified: number | null;
  security_flags: string;
  status: "new" | "recorded" | "dismissed";
}

export async function listInbound(ctx: Ctx, f: { entityId?: string; supplierId?: string; status?: string } = {}) {
  assertCan(ctx, "suppliers.read");
  const where = ["i.org_id = ?"];
  const params: string[] = [ctx.orgId];
  for (const [column, value] of [["i.entity_id", f.entityId], ["i.supplier_id", f.supplierId], ["i.status", f.status]] as const) {
    if (!value) continue;
    where.push(`${column} = ?`);
    params.push(value);
  }
  return db().all<InboundRow>(
    `SELECT i.id, i.from_address, i.subject, i.body, i.received_at, i.entity_type, i.entity_id, i.supplier_id, s.name AS supplier_name, i.sender_verified, i.security_flags, i.status
     FROM inbound_emails i LEFT JOIN suppliers s ON s.id = i.supplier_id WHERE ${where.join(" AND ")} ORDER BY i.received_at DESC LIMIT 100`,
    params,
  );
}

export async function getInbound(ctx: Ctx, id: string) {
  assertCan(ctx, "suppliers.read");
  const r = await db().get<InboundRow>("SELECT i.*, s.name AS supplier_name FROM inbound_emails i LEFT JOIN suppliers s ON s.id = i.supplier_id WHERE i.org_id = ? AND i.id = ?", [ctx.orgId, id]);
  if (!r) throw new NotFoundError("Email");
  return r;
}

export async function setInboundStatus(ctx: Ctx, id: string, status: "recorded" | "dismissed") {
  assertCan(ctx, "negotiations.manage");
  const r = await db().run("UPDATE inbound_emails SET status = ?, handled_by = ? WHERE org_id = ? AND id = ?", [status, ctx.userId, ctx.orgId, id]);
  if (!r.changes) throw new NotFoundError("Email");
}
