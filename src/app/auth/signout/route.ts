import { NextResponse } from "next/server";
import { signOut } from "@/server/auth/session";
import { sameOrigin, safeReturnTo } from "@/server/security/origin";

/** Sign-out is a POST from our own pages only, so a third-party page can't sign people out. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return new Response("Forbidden", { status: 403 });
  await signOut();
  const form = await req.formData().catch(() => null);
  const back = form?.get("returnTo");
  // Only an invitation page may be returned to, so the person can accept it with the right account.
  if (typeof back === "string" && safeReturnTo(back, "") .startsWith("/invite/")) return NextResponse.redirect(new URL(safeReturnTo(back), req.url), 303);
  return NextResponse.redirect(new URL("/login?signed_out=1", req.url), 303);
}

/** Signing out changes state, so it is never done by a link; a typed address just goes back to the app. */
export async function GET(req: Request) {
  return NextResponse.redirect(new URL("/app", req.url), 303);
}
