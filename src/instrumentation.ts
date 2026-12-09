/**
 * Server error reporting. Next.js calls onRequestError for every uncaught error in a page,
 * route handler, server action or middleware. Each one becomes a single structured JSON line
 * (redacted, no request bodies or cookies), which Vercel's logs, a log drain or an error tracker
 * can collect and alert on. The digest matches the reference shown to the person on screen.
 */
export async function register() {
  // Nothing to start: logging is synchronous and the database pool is created lazily.
}

export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string; renderSource?: string },
) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { log } = await import("@/server/log");
  const digest = typeof error === "object" && error && "digest" in error ? String((error as { digest?: unknown }).digest) : undefined;
  // Only the path, never the query string: it can carry tokens (invitations) or search terms.
  log.error("request failed", error, { route: context.routePath, routeType: context.routeType, method: request.method, path: request.path.split("?")[0], digest });
}
