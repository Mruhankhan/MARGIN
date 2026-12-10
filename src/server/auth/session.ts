import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/server/db/client";
import { isProduction } from "@/server/config";
import { randomToken, sha256 } from "@/server/security/crypto";
import { ctxForUser, type Ctx } from "@/server/services/context";

/**
 * Sessions. The cookie holds a random 256-bit token; the database stores only its
 * SHA-256 hash, so a database read is not enough to hijack a session. A new token is
 * issued at every sign-in (no session fixation). Sessions expire after 7 days without
 * use and 30 days after sign-in at the latest. The membership is re-checked on every
 * request, so suspending or removing a member takes effect immediately.
 */
export const SESSION_COOKIE = isProduction() ? "__Host-margin_session" : "margin_session";
const IDLE_MS = 7 * 86_400_000;
const ABSOLUTE_MS = 30 * 86_400_000;
const TOUCH_MS = 60 * 60_000;

export interface Account {
  id: string;
  email: string;
  name: string;
  pictureUrl: string | null;
}

export interface Session {
  id: string;
  account: Account;
  /** The active organization membership, or null if the account has none selected. */
  ctx: Ctx | null;
}

const cookieOptions = (expires: Date) => ({ httpOnly: true, secure: isProduction(), sameSite: "lax" as const, path: "/", expires });

/** Records that a membership was used, for "Last active" on People. Kept after the session ends. */
async function markActive(userId: string, now: number): Promise<void> {
  await db().run("UPDATE users SET last_active_at = ? WHERE id = ?", [new Date(now).toISOString(), userId]);
}

/** Creates a session for a signed-in account and sets the cookie. Call from a route handler or server action. */
export async function createSession(accountId: string, membership: { userId: string; orgId: string } | null): Promise<void> {
  const token = randomToken();
  const now = Date.now();
  const absolute = new Date(now + ABSOLUTE_MS);
  const ua = (await headers()).get("user-agent")?.slice(0, 300) ?? null;
  await db().run(
    "INSERT INTO sessions (id, account_id, user_id, org_id, expires_at, absolute_expires_at, last_seen_at, user_agent, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    [sha256(token), accountId, membership?.userId ?? null, membership?.orgId ?? null, new Date(now + IDLE_MS).toISOString(), absolute.toISOString(), new Date(now).toISOString(), ua, new Date(now).toISOString()],
  );
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions(absolute));
  if (membership) await markActive(membership.userId, now);
  // Opportunistic cleanup of expired sessions.
  await db().run("DELETE FROM sessions WHERE absolute_expires_at < ? OR expires_at < ?", [new Date(now).toISOString(), new Date(now).toISOString()]);
}

/** The current session, validated against the database. Memoized per request. */
export const getSession = cache(async (): Promise<Session | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  const id = sha256(token);
  const row = await db().get<{ id: string; user_id: string | null; expires_at: string; absolute_expires_at: string; last_seen_at: string; account_id: string; email: string; name: string; picture_url: string | null; disabled_at: string | null }>(
    `SELECT s.id, s.user_id, s.expires_at, s.absolute_expires_at, s.last_seen_at, a.id AS account_id, a.email, a.name, a.picture_url, a.disabled_at
     FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.id = ?`,
    [id],
  );
  const now = Date.now();
  if (!row || row.disabled_at || new Date(row.expires_at).getTime() < now || new Date(row.absolute_expires_at).getTime() < now) {
    if (row) await db().run("DELETE FROM sessions WHERE id = ?", [id]);
    return null;
  }
  if (now - new Date(row.last_seen_at).getTime() > TOUCH_MS) {
    await db().run("UPDATE sessions SET last_seen_at = ?, expires_at = LEAST(?::timestamptz, absolute_expires_at) WHERE id = ?", [new Date(now).toISOString(), new Date(now + IDLE_MS).toISOString(), id]);
    if (row.user_id) await markActive(row.user_id, now);
  }
  const ctx = row.user_id ? await ctxForUser(row.user_id) : null;
  if (ctx && ctx.accountId !== row.account_id) return null;
  return { id, account: { id: row.account_id, email: row.email, name: row.name, pictureUrl: row.picture_url }, ctx };
});

export async function getCtx(): Promise<Ctx | null> {
  return (await getSession())?.ctx ?? null;
}

/** Use in server components and actions inside /app. */
/** Where to send someone without a valid session: back to sign-in, keeping the page they asked for. */
async function toLogin(): Promise<never> {
  const h = await headers();
  const jar = await cookies();
  const path = h.get("x-path");
  const params = new URLSearchParams();
  if (jar.get(SESSION_COOKIE)) params.set("error", "session_expired");
  if (path && path.startsWith("/app")) params.set("next", path);
  const q = params.toString();
  redirect(q ? `/login?${q}` : "/login");
}

export async function requireCtx(): Promise<Ctx> {
  const s = await getSession();
  if (!s) return toLogin();
  if (!s.ctx) redirect("/select-organization");
  return s.ctx;
}

export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) return toLogin();
  return s;
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db().run("DELETE FROM sessions WHERE id = ?", [sha256(token)]);
  // Overwrite with the same attributes it was set with: a __Host- cookie can only be replaced by a Secure one.
  jar.set(SESSION_COOKIE, "", { ...cookieOptions(new Date(0)), maxAge: 0 });
}

/** Points the current session at another of the account's active memberships. */
export async function selectMembership(session: Session, userId: string): Promise<Ctx> {
  const ctx = await ctxForUser(userId);
  if (!ctx || ctx.accountId !== session.account.id) throw new Error("You are not an active member of that organization.");
  await db().run("UPDATE sessions SET user_id = ?, org_id = ? WHERE id = ?", [ctx.userId, ctx.orgId, session.id]);
  await markActive(ctx.userId, Date.now());
  return ctx;
}

/** Active memberships of an account, for the organization switcher. */
export function membershipsFor(accountId: string) {
  return db().all<{ user_id: string; org_id: string; org_name: string; role: string }>(
    `SELECT u.id AS user_id, o.id AS org_id, o.name AS org_name, u.role FROM users u JOIN organizations o ON o.id = u.org_id
     WHERE u.account_id = ? AND u.status = 'active' ORDER BY o.name`,
    [accountId],
  );
}

/** Ends every session that uses a membership (after suspension or removal). */
export async function endSessionsForMembership(userId: string): Promise<void> {
  await db().run("UPDATE sessions SET user_id = NULL, org_id = NULL WHERE user_id = ?", [userId]);
}
