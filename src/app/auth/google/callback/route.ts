import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { completeGoogleFlow, type FlowState } from "@/server/auth/google";
import { createSession } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { log } from "@/server/log";
import { unseal } from "@/server/security/crypto";
import { clientIp, rateLimit, RateLimitError } from "@/server/security/rate-limit";
import { resolveAccount } from "@/server/services/identity";
import { acceptInvitation, InvitationError } from "@/server/services/members";
import { recordAudit } from "@/server/services/audit";

export const dynamic = "force-dynamic";
const FLOW_COOKIE = "margin_oauth";

/**
 * Google redirects here after sign-in. Validates state, nonce and PKCE, resolves the
 * account, accepts an invitation if one started the flow, then issues a new session.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const flow = unseal<FlowState>("oauth-flow", jar.get(FLOW_COOKIE)?.value);
  jar.delete({ name: FLOW_COOKIE, path: "/auth/google" });
  const to = (path: string) => NextResponse.redirect(new URL(path, url), 303);
  const fail = (code: string) => to(`/login?error=${code}${flow?.invite ? `&invite=${encodeURIComponent(flow.invite)}` : ""}`);

  if (url.searchParams.get("error")) return fail(url.searchParams.get("error") === "access_denied" ? "oauth_cancelled" : "oauth_failed");
  if (!flow) return fail("oauth_state");
  if (url.searchParams.get("state") !== flow.state) return fail("oauth_state");

  try {
    await rateLimit(`oauth-callback:${clientIp(req.headers)}`, 120, 600);
  } catch (err) {
    if (err instanceof RateLimitError) return fail("rate_limited");
    throw err;
  }

  let identity;
  try {
    identity = await completeGoogleFlow(url, flow);
  } catch (err) {
    log.warn("oauth callback rejected", { reason: err instanceof Error ? err.message : String(err) });
    return fail("oauth_failed");
  }

  const account = await resolveAccount(identity);
  if (!account.ok) return fail(account.code);

  let membership: { userId: string; orgId: string } | null = null;
  if (flow.invite) {
    try {
      membership = await acceptInvitation(flow.invite, { id: account.accountId, email: account.email, name: identity.name });
    } catch (err) {
      if (err instanceof InvitationError) {
        // Sign the person in anyway (their identity is verified) and explain on the invitation page.
        await createSession(account.accountId, null);
        return to(`/invite/${encodeURIComponent(flow.invite)}?error=${err.code}`);
      }
      throw err;
    }
  }

  if (!membership) {
    const memberships = await db().all<{ user_id: string; org_id: string }>(
      "SELECT u.id AS user_id, u.org_id FROM users u WHERE u.account_id = ? AND u.status = 'active' ORDER BY u.created_at",
      [account.accountId],
    );
    if (memberships.length === 1) membership = { userId: memberships[0].user_id, orgId: memberships[0].org_id };
    await createSession(account.accountId, membership);
    if (memberships.length === 0) return to("/select-organization");
    if (memberships.length > 1) return to(`/select-organization?returnTo=${encodeURIComponent(flow.returnTo)}`);
  } else {
    await createSession(account.accountId, membership);
  }

  await recordAudit({ orgId: membership!.orgId, actor: { type: "system" }, action: "auth.signed_in", entityType: "user", entityId: membership!.userId, authorization: "Google OpenID Connect (verified email)", result: "success" });
  return to(flow.invite ? "/app?welcome=1" : flow.returnTo);
}
