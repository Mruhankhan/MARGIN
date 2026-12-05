import "server-only";

/**
 * Mailbox providers for supplier email: Gmail (Gmail API) and Outlook (Microsoft Graph).
 * Separate from sign-in: a mailbox is connected deliberately by someone with
 * integrations.manage, with its own consent screen and scopes.
 */
export type MailProviderKey = "gmail" | "outlook";

export interface TokenSet {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string;
  scope: string;
}

export interface OutboundMail {
  from: string;
  to: string;
  subject: string;
  body: string;
  threadId?: string | null;
}

export interface InboundMail {
  providerMessageId: string;
  providerThreadId: string | null;
  from: string;
  subject: string;
  body: string;
  receivedAt: string;
}

export class ProviderError extends Error {
  constructor(message: string, public status?: number, public reconnect = false) {
    super(message);
  }
}

export interface MailProvider {
  key: MailProviderKey;
  label: string;
  configured(): boolean;
  authorizationUrl(p: { redirectUri: string; state: string; codeChallenge: string; loginHint?: string }): string;
  exchangeCode(p: { code: string; redirectUri: string; codeVerifier: string }): Promise<TokenSet>;
  refresh(refreshToken: string): Promise<TokenSet>;
  mailboxAddress(accessToken: string): Promise<string>;
  send(accessToken: string, mail: OutboundMail): Promise<{ messageId: string; threadId: string | null }>;
  /** Inbox messages received at or after `since`, oldest first, at most `max`. */
  listInbox(accessToken: string, since: Date, max: number): Promise<InboundMail[]>;
}

const NO_CRLF = /[\r\n]/;
function assertHeaderSafe(...values: string[]) {
  for (const v of values) if (NO_CRLF.test(v)) throw new ProviderError("Email headers can't contain line breaks.");
}

async function call<T>(url: string, init: RequestInit & { token?: string }, what: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("authorization", `Bearer ${init.token}`);
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(15_000) });
  } catch (err) {
    throw new ProviderError(`${what}: the provider could not be reached (${err instanceof Error ? err.name : "network error"}).`);
  }
  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { error?: { message?: string } | string; error_description?: string };
      detail = typeof body.error === "string" ? `${body.error}${body.error_description ? `: ${body.error_description}` : ""}` : (body.error?.message ?? "");
    } catch {
      /* not JSON */
    }
    throw new ProviderError(`${what} failed (HTTP ${res.status})${detail ? `: ${detail.slice(0, 200)}` : ""}.`, res.status, res.status === 401 || /invalid_grant/.test(detail));
  }
  if (res.status === 202 || res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function tokenSet(t: { access_token: string; refresh_token?: string; expires_in?: number; scope?: string }, previousRefresh: string | null = null): TokenSet {
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token ?? previousRefresh,
    expiresAt: new Date(Date.now() + (t.expires_in ?? 3600) * 1000).toISOString(),
    scope: t.scope ?? "",
  };
}

const form = (o: Record<string, string>) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });

// ---------------------------------------------------------------- Gmail

const GOOGLE_AUTH = () => process.env.GOOGLE_OAUTH_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = () => process.env.GOOGLE_OAUTH_TOKEN_URL || "https://oauth2.googleapis.com/token";
const GMAIL_API = () => process.env.GMAIL_API_URL || "https://gmail.googleapis.com/gmail/v1";
const GMAIL_SCOPES = "openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly";

function encodeHeader(v: string) {
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`;
}

export function buildRfc822(m: OutboundMail): string {
  assertHeaderSafe(m.from, m.to, m.subject);
  const body = Buffer.from(m.body, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
  return [`From: ${m.from}`, `To: ${m.to}`, `Subject: ${encodeHeader(m.subject)}`, "MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", body].join("\r\n");
}

type GmailPart = { mimeType?: string; body?: { data?: string }; parts?: GmailPart[]; headers?: { name: string; value: string }[] };

function gmailText(p: GmailPart | undefined): string {
  if (!p) return "";
  if (p.mimeType === "text/plain" && p.body?.data) return Buffer.from(p.body.data, "base64url").toString("utf8");
  for (const c of p.parts ?? []) {
    const t = gmailText(c);
    if (t) return t;
  }
  if (p.mimeType === "text/html" && p.body?.data) return Buffer.from(p.body.data, "base64url").toString("utf8").replace(/<[^>]+>/g, " ");
  return "";
}

export const gmail: MailProvider = {
  key: "gmail",
  label: "Gmail",
  configured: () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  authorizationUrl({ redirectUri, state, codeChallenge, loginHint }) {
    const u = new URL(GOOGLE_AUTH());
    u.search = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: GMAIL_SCOPES,
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "false",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      ...(loginHint ? { login_hint: loginHint } : {}),
    }).toString();
    return u.toString();
  },
  async exchangeCode({ code, redirectUri, codeVerifier }) {
    const t = await call<{ access_token: string; refresh_token?: string; expires_in: number; scope: string }>(
      GOOGLE_TOKEN(),
      form({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: codeVerifier }),
      "Gmail authorization",
    );
    return tokenSet(t);
  },
  async refresh(refreshToken) {
    const t = await call<{ access_token: string; expires_in: number; scope: string; refresh_token?: string }>(
      GOOGLE_TOKEN(),
      form({ refresh_token: refreshToken, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, grant_type: "refresh_token" }),
      "Gmail token refresh",
    );
    return tokenSet(t, refreshToken);
  },
  async mailboxAddress(token) {
    const p = await call<{ emailAddress: string }>(`${GMAIL_API()}/users/me/profile`, { token }, "Reading the Gmail address");
    return p.emailAddress;
  },
  async send(token, m) {
    const raw = Buffer.from(buildRfc822(m), "utf8").toString("base64url");
    const out = await call<{ id: string; threadId: string }>(
      `${GMAIL_API()}/users/me/messages/send`,
      { method: "POST", token, headers: { "content-type": "application/json" }, body: JSON.stringify(m.threadId ? { raw, threadId: m.threadId } : { raw }) },
      "Sending through Gmail",
    );
    return { messageId: out.id, threadId: out.threadId ?? null };
  },
  async listInbox(token, since, max) {
    const q = `in:inbox after:${Math.floor(since.getTime() / 1000)}`;
    const list = await call<{ messages?: { id: string }[] }>(`${GMAIL_API()}/users/me/messages?${new URLSearchParams({ q, maxResults: String(max) })}`, { token }, "Reading the Gmail inbox");
    const out: InboundMail[] = [];
    for (const { id } of list.messages ?? []) {
      const msg = await call<{ id: string; threadId: string; internalDate: string; payload: GmailPart }>(`${GMAIL_API()}/users/me/messages/${encodeURIComponent(id)}?format=full`, { token }, "Reading a Gmail message");
      const header = (n: string) => msg.payload.headers?.find((h) => h.name.toLowerCase() === n)?.value ?? "";
      out.push({ providerMessageId: msg.id, providerThreadId: msg.threadId, from: header("from"), subject: header("subject"), body: gmailText(msg.payload).slice(0, 50_000), receivedAt: new Date(Number(msg.internalDate)).toISOString() });
    }
    return out.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  },
};

// ---------------------------------------------------------------- Outlook (Microsoft Graph)

const MS_TENANT = () => process.env.MICROSOFT_TENANT_ID || "common";
const MS_LOGIN = () => process.env.MICROSOFT_LOGIN_URL || "https://login.microsoftonline.com";
const GRAPH = () => process.env.MICROSOFT_GRAPH_URL || "https://graph.microsoft.com/v1.0";
const MS_SCOPES = "offline_access openid email User.Read Mail.Send Mail.Read";

type GraphMessage = { id: string; conversationId: string | null; subject: string | null; receivedDateTime: string; from?: { emailAddress?: { address?: string; name?: string } }; body?: { content?: string; contentType?: string } };

export const outlook: MailProvider = {
  key: "outlook",
  label: "Outlook",
  configured: () => Boolean(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET),
  authorizationUrl({ redirectUri, state, codeChallenge, loginHint }) {
    const u = new URL(`${MS_LOGIN()}/${MS_TENANT()}/oauth2/v2.0/authorize`);
    u.search = new URLSearchParams({
      client_id: process.env.MICROSOFT_CLIENT_ID!,
      redirect_uri: redirectUri,
      response_type: "code",
      response_mode: "query",
      scope: MS_SCOPES,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      prompt: "select_account",
      ...(loginHint ? { login_hint: loginHint } : {}),
    }).toString();
    return u.toString();
  },
  async exchangeCode({ code, redirectUri, codeVerifier }) {
    const t = await call<{ access_token: string; refresh_token?: string; expires_in: number; scope: string }>(
      `${MS_LOGIN()}/${MS_TENANT()}/oauth2/v2.0/token`,
      form({ code, client_id: process.env.MICROSOFT_CLIENT_ID!, client_secret: process.env.MICROSOFT_CLIENT_SECRET!, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: codeVerifier, scope: MS_SCOPES }),
      "Outlook authorization",
    );
    return tokenSet(t);
  },
  async refresh(refreshToken) {
    const t = await call<{ access_token: string; refresh_token?: string; expires_in: number; scope: string }>(
      `${MS_LOGIN()}/${MS_TENANT()}/oauth2/v2.0/token`,
      form({ refresh_token: refreshToken, client_id: process.env.MICROSOFT_CLIENT_ID!, client_secret: process.env.MICROSOFT_CLIENT_SECRET!, grant_type: "refresh_token", scope: MS_SCOPES }),
      "Outlook token refresh",
    );
    return tokenSet(t, refreshToken);
  },
  async mailboxAddress(token) {
    const me = await call<{ mail: string | null; userPrincipalName: string }>(`${GRAPH()}/me?$select=mail,userPrincipalName`, { token }, "Reading the Outlook address");
    return me.mail || me.userPrincipalName;
  },
  async send(token, m) {
    assertHeaderSafe(m.to, m.subject);
    // Create the message first so we learn its id and conversation, then send it.
    const draft = await call<{ id: string; conversationId: string | null }>(
      `${GRAPH()}/me/messages`,
      { method: "POST", token, headers: { "content-type": "application/json" }, body: JSON.stringify({ subject: m.subject, body: { contentType: "Text", content: m.body }, toRecipients: [{ emailAddress: { address: m.to } }] }) },
      "Preparing the Outlook message",
    );
    await call<void>(`${GRAPH()}/me/messages/${encodeURIComponent(draft.id)}/send`, { method: "POST", token }, "Sending through Outlook");
    return { messageId: draft.id, threadId: draft.conversationId };
  },
  async listInbox(token, since, max) {
    const q = new URLSearchParams({
      $filter: `receivedDateTime ge ${since.toISOString()}`,
      $orderby: "receivedDateTime asc",
      $top: String(max),
      $select: "id,conversationId,subject,receivedDateTime,from,body",
    });
    const r = await call<{ value: GraphMessage[] }>(`${GRAPH()}/me/mailFolders/inbox/messages?${q}`, { token, headers: { prefer: 'outlook.body-content-type="text"' } }, "Reading the Outlook inbox");
    return r.value.map((m) => ({
      providerMessageId: m.id,
      providerThreadId: m.conversationId,
      from: m.from?.emailAddress?.address ?? "",
      subject: m.subject ?? "",
      body: (m.body?.content ?? "").slice(0, 50_000),
      receivedAt: new Date(m.receivedDateTime).toISOString(),
    }));
  },
};

export const MAIL_PROVIDERS: Record<MailProviderKey, MailProvider> = { gmail, outlook };
