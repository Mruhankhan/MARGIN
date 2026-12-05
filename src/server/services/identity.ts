import { db } from "@/server/db/client";
import { newId } from "@/shared/ids";

export interface VerifiedIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture: string | null;
}

export type AccountResult = { ok: true; accountId: string; email: string } | { ok: false; code: "email_unverified" | "account_conflict" | "account_disabled" };

/**
 * Finds or creates the login account for a Google identity.
 *
 * - Accounts are keyed by Google's stable subject id, never by email alone.
 * - An unverified Google email is refused.
 * - If the email already belongs to an account with a different Google subject,
 *   sign-in is refused rather than silently linking the two (account takeover
 *   through a recycled or re-registered address).
 */
export async function resolveAccount(id: VerifiedIdentity): Promise<AccountResult> {
  if (!id.emailVerified) return { ok: false, code: "email_unverified" };
  const email = id.email.trim();
  const now = new Date().toISOString();
  return db().tx(async () => {
    const bySub = await db().get<{ id: string; email: string; disabled_at: string | null }>("SELECT id, email, disabled_at FROM accounts WHERE google_sub = ? FOR UPDATE", [id.sub]);
    if (bySub) {
      if (bySub.disabled_at) return { ok: false, code: "account_disabled" } as const;
      const clash = bySub.email.toLowerCase() !== email.toLowerCase() && (await db().get("SELECT 1 FROM accounts WHERE lower(email) = lower(?) AND id <> ?", [email, bySub.id]));
      await db().run("UPDATE accounts SET email = ?, email_verified = 1, name = ?, picture_url = ?, last_login_at = ? WHERE id = ?", [clash ? bySub.email : email, id.name, id.picture, now, bySub.id]);
      return { ok: true, accountId: bySub.id, email: clash ? bySub.email : email } as const;
    }
    const byEmail = await db().get<{ id: string }>("SELECT id FROM accounts WHERE lower(email) = lower(?)", [email]);
    if (byEmail) return { ok: false, code: "account_conflict" } as const;
    const accountId = newId("acc");
    await db().run(
      "INSERT INTO accounts (id, google_sub, email, email_verified, name, picture_url, created_at, last_login_at) VALUES (?,?,?,?,?,?,?,?)",
      [accountId, id.sub, email, 1, id.name, id.picture, now, now],
    );
    return { ok: true, accountId, email } as const;
  });
}

export async function getAccount(accountId: string) {
  return db().get<{ id: string; email: string; name: string; picture_url: string | null }>("SELECT id, email, name, picture_url FROM accounts WHERE id = ? AND disabled_at IS NULL", [accountId]);
}
