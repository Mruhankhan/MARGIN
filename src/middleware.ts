import { NextResponse, type NextRequest } from "next/server";

/** Cheap edge gate: no session cookie, no app. Full validation happens server-side in requireCtx(). */
export function middleware(req: NextRequest) {
  if (!req.cookies.get("meridian_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", req.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  const res = NextResponse.next();
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "same-origin");
  return res;
}

export const config = { matcher: ["/app/:path*"] };
