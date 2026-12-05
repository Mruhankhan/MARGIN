import { randomBytes } from "node:crypto";

/** Prefixed, URL-safe identifiers: sup_8f3k2m9q. */
export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("base64url").replace(/[-_]/g, "").slice(0, 10).toLowerCase()}`;
}
