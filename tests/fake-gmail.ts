import { vi } from "vitest";
import { db } from "@/server/db/client";
import { encryptToken } from "@/server/security/crypto";

/**
 * A stand-in for the Gmail HTTP API, installed by replacing fetch. It records what
 * Margin sends and serves an inbox the test controls. Nothing leaves the process.
 */
export interface FakeGmail {
  sent: { to: string; subject: string; body: string; threadId: string | null }[];
  inbox: { id: string; threadId: string; from: string; subject: string; body: string; date: Date }[];
  /** When set, the next send fails with this HTTP status. */
  failNextSend: number | null;
  restore(): void;
}

function decodeRaw(raw: string) {
  const text = Buffer.from(raw, "base64url").toString("utf8");
  const [head, ...rest] = text.split("\r\n\r\n");
  const h = (n: string) => head.split("\r\n").find((l) => l.toLowerCase().startsWith(`${n}:`))?.slice(n.length + 1).trim() ?? "";
  return { to: h("to"), subject: h("subject"), body: Buffer.from(rest.join("\r\n\r\n").replace(/\r\n/g, ""), "base64").toString("utf8") };
}

export function installFakeGmail(): FakeGmail {
  const state: FakeGmail = {
    sent: [],
    inbox: [],
    failNextSend: null,
    restore: () => vi.unstubAllGlobals(),
  };
  let n = 0;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname !== "gmail.googleapis.com") throw new Error(`Unexpected network call in test: ${url.href}`);
    if (url.pathname.endsWith("/messages/send")) {
      if (state.failNextSend) {
        const status = state.failNextSend;
        state.failNextSend = null;
        return json({ error: { code: status, message: status === 401 ? "Invalid Credentials" : "Backend Error" } }, status);
      }
      const { raw, threadId } = JSON.parse(String(init?.body)) as { raw: string; threadId?: string };
      const m = decodeRaw(raw);
      n++;
      const tid = threadId ?? `thread-${n}`;
      state.sent.push({ ...m, threadId: tid });
      return json({ id: `msg-${n}`, threadId: tid });
    }
    if (url.pathname.endsWith("/users/me/messages")) return json({ messages: state.inbox.map((m) => ({ id: m.id })) });
    const one = url.pathname.match(/\/messages\/([^/]+)$/);
    if (one) {
      const m = state.inbox.find((x) => x.id === decodeURIComponent(one[1]));
      if (!m) return json({ error: { code: 404, message: "Not found" } }, 404);
      return json({
        id: m.id,
        threadId: m.threadId,
        internalDate: String(m.date.getTime()),
        payload: { mimeType: "text/plain", headers: [{ name: "From", value: m.from }, { name: "Subject", value: m.subject }], body: { data: Buffer.from(m.body).toString("base64url") } },
      });
    }
    return json({ error: { code: 404, message: "Not found" } }, 404);
  });
  return state;
}

/** Inserts a connected Gmail mailbox for an organization (as if an admin had completed OAuth). */
export async function connectFakeMailbox(orgId: string, userId: string, email = "purchasing@fixture-a.example", id = "mbx_fixture") {
  const now = new Date().toISOString();
  const expires = new Date(Date.now() + 3600_000).toISOString();
  await db().run(
    `INSERT INTO mail_connections (id, org_id, user_id, provider, email_address, access_token_enc, refresh_token_enc, token_expires_at, scopes, status, is_default, last_sync_at, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, orgId, userId, "gmail", email, encryptToken("fake-access", id), encryptToken("fake-refresh", id), expires, "gmail.send gmail.readonly", "connected", 1, new Date(Date.now() - 86_400_000).toISOString(), now, now],
  );
  return id;
}
