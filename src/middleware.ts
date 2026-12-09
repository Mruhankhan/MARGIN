import { NextResponse, type NextRequest } from "next/server";
import { THEME_SCRIPT_HASH } from "@/shared/theme-script";

const SESSION_COOKIES = ["__Host-margin_session", "margin_session"];
/** Server-rendered routes: these get a per-request nonce, and only nonced scripts may run. */
const DYNAMIC = /^\/(app|login|signup|onboarding|invite|select-organization|auth)(\/|$)/;

function csp(nonce: string | null, dev: boolean) {
  const script = nonce
    ? `'self' 'nonce-${nonce}' 'strict-dynamic' '${THEME_SCRIPT_HASH}'${dev ? " 'unsafe-eval'" : ""}`
    : // Prerendered public pages can't carry a per-request nonce; they hold no user data.
      `'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`;
  return [
    "default-src 'self'",
    `script-src ${script}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

/**
 * Security headers for every page, and a cheap gate for the app: no session cookie, no app.
 * Full session validation happens server-side in requireCtx().
 */
export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path.startsWith("/app") && !SESSION_COOKIES.some((c) => req.cookies.get(c))) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", path + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  // File downloads carry their own stricter sandbox policy; don't replace it.
  if (path.startsWith("/app/documents/")) return NextResponse.next();
  const dev = process.env.NODE_ENV !== "production";
  const nonce = DYNAMIC.test(path) ? btoa(crypto.randomUUID()) : null;
  const policy = csp(nonce, dev);
  const headers = new Headers(req.headers);
  headers.set("x-path", path + req.nextUrl.search);
  if (nonce) {
    headers.set("x-nonce", nonce);
    headers.set("content-security-policy", policy); // Next.js reads the nonce from here for its own scripts.
  }
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", policy);
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  if (!dev) res.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  return res;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|robots.txt|sitemap.xml).*)" }],
};
