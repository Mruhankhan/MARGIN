import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

/** 32 random bytes, URL-safe. Used for session tokens and invitation tokens. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export class MissingSecretError extends Error {
  constructor(name: string) {
    super(`${name} is not set. See docs/DEPLOYMENT.md for how to generate it.`);
  }
}

function secretBytes(name: "AUTH_SECRET" | "TOKEN_ENCRYPTION_KEY"): Buffer {
  const raw = process.env[name];
  if (!raw) {
    // Local development and tests only: a fixed key so a restart keeps sign-in state.
    if (process.env.NODE_ENV !== "production") return createHash("sha256").update(`margin-dev-only-${name}`).digest();
    throw new MissingSecretError(name);
  }
  const b = /^[A-Za-z0-9+/=_-]+$/.test(raw) && raw.length >= 43 ? Buffer.from(raw, "base64") : Buffer.from(raw);
  if (b.length < 32) throw new Error(`${name} must be at least 32 bytes (generate one with: openssl rand -base64 32).`);
  return b;
}

function key(name: "AUTH_SECRET" | "TOKEN_ENCRYPTION_KEY", purpose: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secretBytes(name), Buffer.alloc(0), `margin:${purpose}`, 32));
}

/** AES-256-GCM. Output: base64url(iv | tag | ciphertext). `purpose` binds the ciphertext to one use. */
function encrypt(k: Buffer, plaintext: string, aad: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  c.setAAD(Buffer.from(aad));
  const body = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

function decrypt(k: Buffer, sealed: string, aad: string): string | null {
  try {
    const raw = Buffer.from(sealed, "base64url");
    if (raw.length < 29) return null;
    const d = createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12));
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Seals short-lived state (the OAuth flow cookie) so the browser can carry it but not read or alter it. */
export function seal(purpose: string, value: unknown, ttlSeconds: number): string {
  return encrypt(key("AUTH_SECRET", purpose), JSON.stringify({ v: value, exp: Date.now() + ttlSeconds * 1000 }), purpose);
}

export function unseal<T>(purpose: string, sealed: string | undefined): T | null {
  if (!sealed) return null;
  const text = decrypt(key("AUTH_SECRET", purpose), sealed, purpose);
  if (!text) return null;
  try {
    const { v, exp } = JSON.parse(text) as { v: T; exp: number };
    return Date.now() <= exp ? v : null;
  } catch {
    return null;
  }
}

/** Encrypts third-party OAuth tokens at rest. `context` (e.g. the connection id) is bound as associated data. */
export function encryptToken(token: string, context: string): string {
  return encrypt(key("TOKEN_ENCRYPTION_KEY", "mail-token"), token, context);
}

export function decryptToken(sealed: string, context: string): string {
  const out = decrypt(key("TOKEN_ENCRYPTION_KEY", "mail-token"), sealed, context);
  if (out == null) throw new Error("A stored token could not be decrypted. Reconnect the mailbox.");
  return out;
}
