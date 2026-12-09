import Link from "next/link";
import { PendingButton } from "@/components/client/pending-button";
import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/auth";
import { ROLES } from "@/server/auth/rbac";
import { membershipsFor, requireSession } from "@/server/auth/session";
import { safeReturnTo } from "@/server/security/origin";
import { db } from "@/server/db/client";
import { selectOrganizationAction } from "../account-actions";

export const metadata = { title: "Choose an organization" };
export const dynamic = "force-dynamic";

export default async function SelectOrganizationPage({ searchParams }: { searchParams: Promise<{ returnTo?: string; error?: string }> }) {
  const sp = await searchParams;
  const session = await requireSession();
  const memberships = await membershipsFor(session.account.id);
  if (memberships.length === 0) {
    // Someone whose access was suspended or removed should be told so, not offered a blank new organization.
    const lost = await db().all<{ org_name: string; status: string }>(
      "SELECT o.name AS org_name, u.status FROM users u JOIN organizations o ON o.id = u.org_id WHERE u.account_id = ? AND u.status IN ('suspended','removed') ORDER BY u.status_changed_at DESC NULLS LAST",
      [session.account.id],
    );
    if (!lost.length) redirect("/onboarding");
    return (
      <AuthFrame side={<h2>Your access has changed.</h2>}>
        <h1 className="auth-title">No active organization</h1>
        <div className="notice" data-tone="warn" role="status">
          Your access to {lost.map((l) => l.org_name).join(", ")} was {lost[0].status === "removed" ? "removed" : "suspended"} by an administrator. Ask them to restore it if you still need it.
        </div>
        <p className="auth-sub mt-4">Signed in as {session.account.email}.</p>
        <div className="row wrap mt-3">
          <Link className="btn" href="/onboarding">
            Create a new organization instead
          </Link>
          <form action="/auth/signout" method="post">
            <button type="submit" className="btn btn-ghost">
              Sign out
            </button>
          </form>
        </div>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame side={<h2>Choose where to work.</h2>}>
      <h1 className="auth-title">
        Your organizations
      </h1>
      <p className="auth-sub">
        Signed in as {session.account.email}. Each organization’s data is separate.
      </p>
      {sp.error ? (
        <div className="notice" data-tone="bad" role="alert">
          You’re not an active member of that organization any more.
        </div>
      ) : session.ctx === null ? (
        <div className="notice">
          Pick an organization to continue. If one you expected is missing, your access there may have been suspended.
        </div>
      ) : null}
      <ul className="list-plain choice-list">
        {memberships.map((m) => (
          <li key={m.user_id}>
            <form action={selectOrganizationAction}>
              <input type="hidden" name="userId" value={m.user_id} />
              <input type="hidden" name="returnTo" value={safeReturnTo(sp.returnTo)} />
              <PendingButton className="choice">
                <span>
                  <span className="strong">{m.org_name}</span>
                  <br />
                  <span className="xs ink2">{ROLES[m.role]?.name ?? m.role}</span>
                </span>
                {session.ctx?.userId === m.user_id ? <span className="xs ink2">Current</span> : null}
              </PendingButton>
            </form>
          </li>
        ))}
      </ul>
      <p className="small ink2 mt-6">
        <Link className="link" href="/onboarding">
          Create another organization
        </Link>
      </p>
      <form action="/auth/signout" method="post" className="mt-3">
        <button type="submit" className="btn btn-ghost btn-sm btn-inline">
          Sign out
        </button>
      </form>
    </AuthFrame>
  );
}
