/**
 * Email provider adapters. Only the sandbox is implemented; Gmail and Outlook
 * adapters declare their contract and report not-configured until OAuth is set up.
 */
export interface OutboundEmail {
  to: string;
  subject: string;
  body: string;
}
export interface SendResult {
  ok: boolean;
  delivered: boolean;
  providerMessageId: string | null;
  note: string;
}
export interface EmailProvider {
  key: string;
  configured(): boolean;
  send(msg: OutboundEmail): Promise<SendResult>;
}

export const sandboxEmail: EmailProvider = {
  key: "sandbox_email",
  configured: () => true,
  async send() {
    return { ok: true, delivered: false, providerMessageId: null, note: "Stored in the Meridian sandbox outbox. Not delivered to any real recipient." };
  },
};

function oauthAdapter(key: string, envVar: string): EmailProvider {
  return {
    key,
    configured: () => Boolean(process.env[envVar]),
    async send() {
      return { ok: false, delivered: false, providerMessageId: null, note: `${key} is not configured. Connect it under Integrations.` };
    },
  };
}

export const EMAIL_PROVIDERS: Record<string, EmailProvider> = {
  sandbox_email: sandboxEmail,
  gmail: oauthAdapter("gmail", "GMAIL_OAUTH_CLIENT_ID"),
  outlook: oauthAdapter("outlook", "MS_GRAPH_CLIENT_ID"),
};

export function activeEmailProvider(): EmailProvider {
  return Object.values(EMAIL_PROVIDERS).find((p) => p.key !== "sandbox_email" && p.configured()) ?? sandboxEmail;
}
