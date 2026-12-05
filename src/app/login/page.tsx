import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthFrame, AUTH_ERRORS, GoogleButton } from "@/components/auth";
import { getSession } from "@/server/auth/session";
import { configuredIntegrations } from "@/server/config";
import { safeReturnTo } from "@/server/security/origin";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; signed_out?: string; invite?: string }> }) {
  const sp = await searchParams;
  const session = await getSession();
  if (session && !sp.error) redirect(session.ctx ? safeReturnTo(sp.next) : "/select-organization");
  const configured = configuredIntegrations().googleSignIn;
  const error = sp.error ? (AUTH_ERRORS[sp.error] ?? AUTH_ERRORS.oauth_failed) : !configured ? AUTH_ERRORS.not_configured : null;
  return (
    <AuthFrame
      side={
        <>
          <h2>A person approves every commitment.</h2>
          <p className="mt-3" style={{ color: "#b5bab4", maxWidth: "40ch" }}>
            Margin runs sourcing, negotiation and contract review inside your company’s limits. Agents prepare the work; people with the right authority decide.
          </p>
        </>
      }
    >
      <h1 className="display" style={{ fontSize: 34, fontWeight: 400, marginBottom: 8 }}>
        Sign in to Margin
      </h1>
      <p className="small ink2" style={{ marginBottom: 24 }}>
        Use the Google account you use for work.
      </p>
      {sp.signed_out ? (
        <div className="notice" data-tone="good" role="status" style={{ marginBottom: 16 }}>
          You’ve signed out.
        </div>
      ) : null}
      {error ? (
        <div className="notice" data-tone="bad" role="alert" style={{ marginBottom: 16 }}>
          {error}
          {sp.invite ? (
            <>
              {" "}
              <Link className="link" href={`/invite/${encodeURIComponent(sp.invite)}`}>
                Back to the invitation
              </Link>
            </>
          ) : null}
        </div>
      ) : null}
      <GoogleButton returnTo={safeReturnTo(sp.next)} invite={sp.invite} disabled={!configured} />
      <p className="small ink2 mt-6">
        New to Margin?{" "}
        <Link className="link" href="/signup">
          Create an organization
        </Link>
        . Joining your company’s workspace? Use the invitation link your administrator sent you.
      </p>
    </AuthFrame>
  );
}
