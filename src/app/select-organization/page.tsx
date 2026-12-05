import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/auth";
import { ROLES } from "@/server/auth/rbac";
import { membershipsFor, requireSession } from "@/server/auth/session";
import { safeReturnTo } from "@/server/security/origin";
import { selectOrganizationAction } from "../account-actions";

export const metadata = { title: "Choose an organization" };
export const dynamic = "force-dynamic";

export default async function SelectOrganizationPage({ searchParams }: { searchParams: Promise<{ returnTo?: string; error?: string }> }) {
  const sp = await searchParams;
  const session = await requireSession();
  const memberships = await membershipsFor(session.account.id);
  if (memberships.length === 0) redirect("/onboarding");
  return (
    <AuthFrame side={<h2>Choose where to work.</h2>}>
      <h1 className="display" style={{ fontSize: 30, fontWeight: 400, marginBottom: 6 }}>
        Your organizations
      </h1>
      <p className="small ink2" style={{ marginBottom: 20 }}>
        Signed in as {session.account.email}. Each organization’s data is separate.
      </p>
      {sp.error ? (
        <div className="notice" data-tone="bad" role="alert" style={{ marginBottom: 16 }}>
          You’re not an active member of that organization any more.
        </div>
      ) : session.ctx === null ? (
        <div className="notice" style={{ marginBottom: 16 }}>
          Pick an organization to continue. If one you expected is missing, your access there may have been suspended.
        </div>
      ) : null}
      <ul className="list-plain" style={{ display: "grid", gap: 8 }}>
        {memberships.map((m) => (
          <li key={m.user_id}>
            <form action={selectOrganizationAction}>
              <input type="hidden" name="userId" value={m.user_id} />
              <input type="hidden" name="returnTo" value={safeReturnTo(sp.returnTo)} />
              <button type="submit" className="choice">
                <span>
                  <span className="strong">{m.org_name}</span>
                  <br />
                  <span className="xs ink2">{ROLES[m.role]?.name ?? m.role}</span>
                </span>
                {session.ctx?.userId === m.user_id ? <span className="xs ink2">Current</span> : null}
              </button>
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
        <button type="submit" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0 }}>
          Sign out
        </button>
      </form>
    </AuthFrame>
  );
}
