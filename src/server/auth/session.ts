import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { randomBytes } from "node:crypto";
import { db } from "@/server/db/client";
import { ctxForUser, type Ctx } from "@/server/services/context";
import { recordAudit } from "@/server/services/audit";
import { verifyPassword } from "./password";

export const SESSION_COOKIE = "meridian_session";
const SESSION_DAYS = 7;

const attempts = new Map<string, number[]>();
function throttle(key: string) {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < 15 * 60_000);
  if (recent.length >= 8) throw new Error("Too many sign-in attempts. Wait 15 minutes and try again.");
  recent.push(now);
  attempts.set(key, recent);
}

export async function signIn(email: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const normalized = email.trim().toLowerCase();
  try {
    throttle(normalized);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  const user = db().get<{ id: string; org_id: string; password_hash: string }>("SELECT id, org_id, password_hash FROM users WHERE email = ?", [normalized]);
  if (!user || !verifyPassword(password, user.password_hash)) return { ok: false, error: "Email or password is incorrect." };
  const id = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  db().run("INSERT INTO sessions (id, user_id, org_id, expires_at, created_at) VALUES (?,?,?,?,?)", [id, user.id, user.org_id, expires.toISOString(), new Date().toISOString()]);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires });
  const ctx = ctxForUser(user.id)!;
  recordAudit({ orgId: ctx.orgId, actor: { type: "user", ctx }, action: "auth.signed_in", authorization: "password", result: "success" });
  return { ok: true };
}

export async function signOut() {
  const jar = await cookies();
  const id = jar.get(SESSION_COOKIE)?.value;
  if (id) db().run("DELETE FROM sessions WHERE id = ?", [id]);
  jar.delete(SESSION_COOKIE);
}

export async function getCtx(): Promise<Ctx | null> {
  const jar = await cookies();
  const id = jar.get(SESSION_COOKIE)?.value;
  if (!id) return null;
  const s = db().get<{ user_id: string; expires_at: string }>("SELECT user_id, expires_at FROM sessions WHERE id = ?", [id]);
  if (!s || new Date(s.expires_at) < new Date()) return null;
  return ctxForUser(s.user_id);
}

/** Use in server components and actions inside /app. */
export async function requireCtx(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  return ctx;
}

/**
 * Demo workspace only: switch to another fictional user in the same demo
 * organization, so segregation of duties can be exercised without passwords.
 */
export async function switchDemoUser(current: Ctx, userId: string) {
  if (!current.isDemoOrg) throw new Error("User switching is only available in the demonstration workspace.");
  const target = ctxForUser(userId);
  if (!target || target.orgId !== current.orgId) throw new Error("That user is not in this workspace.");
  const jar = await cookies();
  const old = jar.get(SESSION_COOKIE)?.value;
  if (old) db().run("DELETE FROM sessions WHERE id = ?", [old]);
  const id = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  db().run("INSERT INTO sessions (id, user_id, org_id, expires_at, created_at) VALUES (?,?,?,?,?)", [id, target.userId, target.orgId, expires.toISOString(), new Date().toISOString()]);
  jar.set(SESSION_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires });
  recordAudit({ orgId: current.orgId, actor: { type: "user", ctx: current }, action: "auth.switched_demo_user", entityType: "user", entityId: target.userId, authorization: "demo workspace", result: "success" });
}

export function demoUsers(orgId: string) {
  return db().all<{ id: string; name: string; title: string | null; role: string; approval_limit: number }>("SELECT id, name, title, role, approval_limit FROM users WHERE org_id = ? ORDER BY name", [orgId]);
}
