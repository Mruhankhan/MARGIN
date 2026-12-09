import { db } from "@/server/db/client";

export class RateLimitError extends Error {
  status = 429;
  constructor(public retryAfterSeconds: number) {
    super(`Too many requests. Try again in ${Math.ceil(retryAfterSeconds / 60)} minute(s).`);
  }
}

/**
 * Fixed-window rate limit stored in PostgreSQL, so it holds across serverless instances.
 * Returns normally when allowed and throws RateLimitError when over the limit.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  const now = new Date();
  const windowStart = new Date(Math.floor(now.getTime() / (windowSeconds * 1000)) * windowSeconds * 1000);
  const row = await db().get<{ count: number }>(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start = EXCLUDED.window_start THEN rate_limits.count + 1 ELSE 1 END,
       window_start = EXCLUDED.window_start
     RETURNING count`,
    [key.slice(0, 200), windowStart.toISOString()],
  );
  if (row && row.count > limit) throw new RateLimitError(Math.max(1, Math.round((windowStart.getTime() + windowSeconds * 1000 - now.getTime()) / 1000)));
  // Occasionally clear windows that ended long ago.
  if (Math.random() < 0.01) await db().run("DELETE FROM rate_limits WHERE window_start < ?", [new Date(now.getTime() - 86_400_000).toISOString()]);
}

/**
 * Best-effort client address for rate-limit keys. Forwarded headers are trusted only on Vercel (which
 * overwrites them) or when TRUST_PROXY_HEADERS=1 says a trusted proxy sets them; otherwise a client could
 * pick its own key.
 */
export function clientIp(h: Headers): string {
  const trusted = process.env.VERCEL === "1" || process.env.TRUST_PROXY_HEADERS === "1";
  if (!trusted) return "direct";
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}
