import "server-only";
import * as oidc from "openid-client";
import { appUrl } from "@/server/config";

/**
 * Google sign-in with OpenID Connect (authorization code flow + PKCE, state and nonce),
 * implemented with the maintained `openid-client` library. ID tokens are validated by the
 * library (signature, issuer, audience, expiry, nonce).
 *
 * GOOGLE_OIDC_ISSUER exists only for automated tests against a local issuer; plain
 * HTTP is accepted only when that issuer is on localhost.
 */
const GOOGLE_ISSUER = "https://accounts.google.com";

export class AuthNotConfiguredError extends Error {
  constructor() {
    super("Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
  }
}

export const redirectUri = () => `${appUrl()}/auth/google/callback`;

function issuerUrl(): URL {
  return new URL(process.env.GOOGLE_OIDC_ISSUER || GOOGLE_ISSUER);
}

const isLocal = (u: URL) => u.hostname === "localhost" || u.hostname === "127.0.0.1";

let cached: { key: string; config: Promise<oidc.Configuration> } | null = null;

export function googleConfig(): Promise<oidc.Configuration> {
  const id = process.env.GOOGLE_CLIENT_ID;
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!id || !secret) return Promise.reject(new AuthNotConfiguredError());
  const issuer = issuerUrl();
  const key = `${issuer.href}|${id}`;
  if (cached?.key !== key) {
    const insecure = issuer.protocol === "http:" && isLocal(issuer);
    const config = oidc.discovery(issuer, id, secret, undefined, insecure ? { execute: [oidc.allowInsecureRequests] } : undefined);
    config.catch(() => {
      if (cached?.key === key) cached = null;
    });
    cached = { key, config };
  }
  return cached.config;
}

export interface FlowState {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
  invite: string | null;
}

export async function beginGoogleFlow(opts: { returnTo: string; invite: string | null; loginHint?: string }): Promise<{ url: URL; flow: FlowState }> {
  const config = await googleConfig();
  const verifier = oidc.randomPKCECodeVerifier();
  const flow: FlowState = { state: oidc.randomState(), nonce: oidc.randomNonce(), verifier, returnTo: opts.returnTo, invite: opts.invite };
  const params: Record<string, string> = {
    redirect_uri: redirectUri(),
    scope: "openid email profile",
    response_type: "code",
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state: flow.state,
    nonce: flow.nonce,
    prompt: "select_account",
  };
  if (opts.loginHint) params.login_hint = opts.loginHint;
  return { url: oidc.buildAuthorizationUrl(config, params), flow };
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture: string | null;
}

/** Exchanges the code and validates the ID token. Throws on any mismatch. */
export async function completeGoogleFlow(callbackUrl: URL, flow: FlowState): Promise<GoogleIdentity> {
  const config = await googleConfig();
  // The library checks the callback against the registered redirect URI, so rebuild it on the canonical origin.
  const current = new URL(redirectUri());
  current.search = callbackUrl.search;
  const tokens = await oidc.authorizationCodeGrant(config, current, {
    pkceCodeVerifier: flow.verifier,
    expectedState: flow.state,
    expectedNonce: flow.nonce,
    idTokenExpected: true,
  });
  const c = tokens.claims();
  if (!c?.sub) throw new Error("The identity provider returned no subject.");
  const email = typeof c.email === "string" ? c.email.trim() : "";
  if (!email) throw new Error("The Google account has no email address.");
  return {
    sub: String(c.sub),
    email,
    emailVerified: c.email_verified === true,
    name: (typeof c.name === "string" && c.name.trim()) || email.split("@")[0],
    picture: typeof c.picture === "string" ? c.picture : null,
  };
}
