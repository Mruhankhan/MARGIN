import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { AuthNotConfiguredError, beginGoogleFlow } from "@/server/auth/google";
import { isProduction } from "@/server/config";
import { seal } from "@/server/security/crypto";
import { safeReturnTo } from "@/server/security/origin";
import { clientIp, rateLimit, RateLimitError } from "@/server/security/rate-limit";
import { log } from "@/server/log";

export const dynamic = "force-dynamic";
const FLOW_COOKIE = "margin_oauth";

/** Starts Google sign-in: stores state, nonce and PKCE verifier in a sealed, short-lived cookie. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const fail = (code: string) => NextResponse.redirect(new URL(`/login?error=${code}`, url), 303);
  try {
    await rateLimit(`oauth-start:${clientIp(req.headers)}`, 120, 600);
    const invite = url.searchParams.get("invite");
    const { url: target, flow } = await beginGoogleFlow({
      returnTo: safeReturnTo(url.searchParams.get("returnTo")),
      invite: invite && invite.length <= 100 ? invite : null,
      loginHint: url.searchParams.get("hint")?.slice(0, 200) || undefined,
    });
    (await cookies()).set(FLOW_COOKIE, seal("oauth-flow", flow, 600), { httpOnly: true, secure: isProduction(), sameSite: "lax", path: "/auth/google", maxAge: 600 });
    return NextResponse.redirect(target, 303);
  } catch (err) {
    if (err instanceof RateLimitError) return fail("rate_limited");
    if (err instanceof AuthNotConfiguredError) return fail("not_configured");
    log.error("oauth start failed", err);
    return fail("provider_unavailable");
  }
}
