import { appUrl } from "@/server/config";

/**
 * CSRF protection for route handlers that change state. Server actions are checked by
 * Next.js itself; route handlers must check that the request came from our own pages.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const allowed = new Set([new URL(appUrl()).origin, new URL(req.url).origin]);
  if (origin) return allowed.has(origin);
  const site = req.headers.get("sec-fetch-site");
  return site === "same-origin" || site === "none";
}

/**
 * Only same-site relative paths, so a crafted link can't send people elsewhere after sign-in.
 * Browsers strip tabs and newlines from URLs ("/\t/evil.example" becomes "//evil.example"), so any
 * control character, whitespace or backslash is refused, and the result is re-checked by parsing.
 */
export function safeReturnTo(value: string | null | undefined, fallback = "/app"): string {
  if (!value || value.length > 500 || !value.startsWith("/") || value.startsWith("//")) return fallback;
  if (/[\u0000-\u001f\u007f\s\\]/.test(value)) return fallback;
  try {
    const base = new URL("http://margin.invalid");
    const u = new URL(value, base);
    if (u.origin !== base.origin) return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
}
