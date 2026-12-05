import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getCtx } from "@/server/auth/session";
import { appUrl, isProduction } from "@/server/config";
import { MAIL_PROVIDERS, type MailProviderKey } from "@/server/integrations/mail/providers";
import { randomToken, seal } from "@/server/security/crypto";
import { can } from "@/server/services/context";

export const dynamic = "force-dynamic";

/** Starts connecting a Gmail or Outlook mailbox (separate consent from sign-in). */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const back = (q: string) => NextResponse.redirect(new URL(`/app/integrations?${q}`, req.url), 303);
  const ctx = await getCtx();
  if (!ctx) return NextResponse.redirect(new URL("/login?error=session_expired", req.url), 303);
  if (!can(ctx, "integrations.manage")) return back("mail_error=forbidden");
  const p = MAIL_PROVIDERS[provider as MailProviderKey];
  if (!p) return back("mail_error=unknown_provider");
  if (!p.configured() || (!process.env.TOKEN_ENCRYPTION_KEY && isProduction())) return back(`mail_error=not_configured&provider=${provider}`);
  const state = randomToken(24);
  const verifier = randomToken(48);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  (await cookies()).set("margin_mail_oauth", seal("mail-oauth", { state, verifier, provider, userId: ctx.userId }, 600), {
    httpOnly: true,
    secure: isProduction(),
    sameSite: "lax",
    path: "/app/integrations/mail",
    maxAge: 600,
  });
  const url = p.authorizationUrl({ redirectUri: `${appUrl()}/app/integrations/mail/callback/${provider}`, state, codeChallenge: challenge, loginHint: ctx.email });
  return NextResponse.redirect(url, 303);
}
