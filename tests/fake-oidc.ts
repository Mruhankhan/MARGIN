import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createHash, randomBytes } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";

/**
 * A minimal OpenID Connect provider on localhost, standing in for Google in tests.
 * It implements discovery, JWKS and the token endpoint with PKCE verification, and signs
 * real RS256 ID tokens, so Margin's sign-in runs the same validation it does against Google.
 */
export interface FakeUser {
  sub: string;
  email: string;
  email_verified: boolean;
  name: string;
}

export interface FakeIssuer {
  url: string;
  /** The account the browser-facing /authorize endpoint signs in (end-to-end tests). */
  nextUser: FakeUser | null;
  /** What the provider does when the user approves: returns the callback URL Margin receives. */
  authorize(authUrl: URL, user: FakeUser, tamper?: { nonce?: string; audience?: string; expiresIn?: number }): URL;
  close(): Promise<void>;
}

export async function startFakeIssuer(clientId: string, clientSecret: string): Promise<FakeIssuer> {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "RS256", use: "sig" };
  const codes = new Map<string, { user: FakeUser; nonce: string; challenge: string; redirectUri: string; audience: string; expiresIn: number }>();
  let url = "";

  const server: Server = createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const path = new URL(req.url ?? "/", url).pathname;
    if (path === "/.well-known/openid-configuration") {
      return send(200, {
        issuer: url,
        authorization_endpoint: `${url}/authorize`,
        token_endpoint: `${url}/token`,
        jwks_uri: `${url}/jwks`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
      });
    }
    if (path === "/jwks") return send(200, { keys: [jwk] });
    if (path === "/authorize" && api.nextUser) {
      // Browser flow: the "user" approves at once and is redirected back with a code.
      const cb = api.authorize(new URL(req.url ?? "/", url), api.nextUser);
      res.writeHead(302, { location: cb.toString() });
      return res.end();
    }
    if (path === "/token" && req.method === "POST") {
      let raw = "";
      req.on("data", (c: Buffer) => (raw += c.toString()));
      req.on("end", () => {
        void (async () => {
          const form = new URLSearchParams(raw);
          const auth = req.headers.authorization ?? "";
          const basic = auth.startsWith("Basic ") ? Buffer.from(auth.slice(6), "base64").toString().split(":").map(decodeURIComponent) : [form.get("client_id"), form.get("client_secret")];
          if (basic[0] !== clientId || basic[1] !== clientSecret) return send(401, { error: "invalid_client" });
          const entry = codes.get(form.get("code") ?? "");
          codes.delete(form.get("code") ?? ""); // codes are single-use
          if (!entry) return send(400, { error: "invalid_grant" });
          const verifier = form.get("code_verifier") ?? "";
          if (createHash("sha256").update(verifier).digest("base64url") !== entry.challenge) return send(400, { error: "invalid_grant", error_description: "PKCE verification failed" });
          if (form.get("redirect_uri") !== entry.redirectUri) return send(400, { error: "invalid_grant", error_description: "redirect_uri mismatch" });
          const idToken = await new SignJWT({ email: entry.user.email, email_verified: entry.user.email_verified, name: entry.user.name, nonce: entry.nonce })
            .setProtectedHeader({ alg: "RS256", kid: "test-key" })
            .setIssuer(url)
            .setSubject(entry.user.sub)
            .setAudience(entry.audience)
            .setIssuedAt()
            .setExpirationTime(Math.floor(Date.now() / 1000) + entry.expiresIn)
            .sign(privateKey);
          send(200, { access_token: randomBytes(16).toString("hex"), token_type: "Bearer", expires_in: 3600, id_token: idToken, scope: "openid email profile" });
        })();
      });
      return;
    }
    send(404, { error: "not_found" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const api: FakeIssuer = {
    url,
    nextUser: null,
    authorize(authUrl, user, tamper = {}) {
      const p = authUrl.searchParams;
      if (p.get("code_challenge_method") !== "S256" || !p.get("code_challenge")) throw new Error("PKCE is required");
      if (!p.get("state") || !p.get("nonce")) throw new Error("state and nonce are required");
      const code = randomBytes(16).toString("hex");
      codes.set(code, { user, nonce: tamper.nonce ?? p.get("nonce")!, challenge: p.get("code_challenge")!, redirectUri: p.get("redirect_uri")!, audience: tamper.audience ?? clientId, expiresIn: tamper.expiresIn ?? 300 });
      const cb = new URL(p.get("redirect_uri")!);
      cb.searchParams.set("code", code);
      cb.searchParams.set("state", p.get("state")!);
      return cb;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
  return api;
}
