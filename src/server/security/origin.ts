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

/** Only same-site relative paths, so a crafted link can't send people elsewhere after sign-in. */
export function safeReturnTo(value: string | null | undefined, fallback = "/app"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\") || value.length > 500) return fallback;
  return value;
}
