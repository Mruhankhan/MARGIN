import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getCtx } from "@/server/auth/session";
import { appUrl } from "@/server/config";
import { log } from "@/server/log";
import { MAIL_PROVIDERS, ProviderError, type MailProviderKey } from "@/server/integrations/mail/providers";
import { safeEqual, unseal } from "@/server/security/crypto";
import { saveConnection } from "@/server/services/mail";
import { ValidationError } from "@/server/services/context";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const url = new URL(req.url);
  const back = (q: string) => NextResponse.redirect(new URL(`/app/integrations?${q}`, req.url), 303);
  const jar = await cookies();
  const flow = unseal<{ state: string; verifier: string; provider: string; userId: string }>("mail-oauth", jar.get("margin_mail_oauth")?.value);
  jar.delete({ name: "margin_mail_oauth", path: "/app/integrations/mail" });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.redirect(new URL("/login?error=session_expired", req.url), 303);
  if (url.searchParams.get("error")) return back("mail_error=cancelled");
  const state = url.searchParams.get("state") ?? "";
  if (!flow || flow.provider !== provider || flow.userId !== ctx.userId || !safeEqual(state, flow.state)) return back("mail_error=state");
  const p = MAIL_PROVIDERS[provider as MailProviderKey];
  const code = url.searchParams.get("code");
  if (!p || !code) return back("mail_error=state");
  try {
    const tokens = await p.exchangeCode({ code, redirectUri: `${appUrl()}/app/integrations/mail/callback/${provider}`, codeVerifier: flow.verifier });
    const address = await p.mailboxAddress(tokens.accessToken);
    await saveConnection(ctx, p.key, address, tokens);
    return back(`mail_connected=${encodeURIComponent(address)}`);
  } catch (err) {
    if (err instanceof ValidationError) return back(`mail_error=offline_access`);
    log.warn("mailbox connection failed", { provider, reason: err instanceof ProviderError ? err.message : String(err) });
    return back("mail_error=exchange");
  }
}
