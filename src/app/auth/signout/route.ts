import { NextResponse } from "next/server";
import { signOut } from "@/server/auth/session";
import { sameOrigin } from "@/server/security/origin";

/** Sign-out is a POST from our own pages only, so a third-party page can't sign people out. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return new Response("Forbidden", { status: 403 });
  await signOut();
  return NextResponse.redirect(new URL("/login?signed_out=1", req.url), 303);
}
