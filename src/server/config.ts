import "server-only";

/**
 * The public origin of this deployment, used for OAuth redirect URIs and links in emails.
 * Set APP_URL in production (e.g. https://margin.example.com) so redirect URIs never
 * depend on request headers.
 */
export function appUrl(): string {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return `http://localhost:${process.env.PORT ?? 3000}`;
}

export const isProduction = () => process.env.NODE_ENV === "production";

/** Which optional integrations are configured, for honest status displays. */
export function configuredIntegrations() {
  return {
    googleSignIn: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    gmail: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.TOKEN_ENCRYPTION_KEY),
    outlook: Boolean(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET && process.env.TOKEN_ENCRYPTION_KEY),
    openCorporates: Boolean(process.env.OPENCORPORATES_API_TOKEN),
    claude: Boolean((process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) && process.env.MARGIN_MODEL),
    cronSecret: Boolean(process.env.CRON_SECRET),
  };
}
