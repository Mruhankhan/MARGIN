import Link from "next/link";
import { AuthFrame, AUTH_ERRORS, GoogleButton } from "@/components/auth";
import { getSession } from "@/server/auth/session";
import { configuredIntegrations } from "@/server/config";
import { previewInvitation } from "@/server/services/members";
import { acceptInvitationAction } from "../../account-actions";

export const metadata = { title: "Invitation", robots: { index: false } };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  invitation_invalid: "This invitation link is not valid. Check that you copied the whole link.",
  invitation_expired: "This invitation has expired. Ask your administrator to send a new one.",
  invitation_used: "This invitation has already been used or was withdrawn.",
  invitation_email_mismatch: "You signed in with a different Google account from the one this invitation was sent to.",
  already_member: "You’re already a member of this organization.",
};

export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const [inv, session] = await Promise.all([previewInvitation(token), getSession()]);
  const configured = configuredIntegrations().googleSignIn;
  const message = error ? (ERRORS[error] ?? AUTH_ERRORS[error] ?? "Something went wrong with this invitation.") : null;

  if (inv.status !== "valid") {
    return (
      <AuthFrame side={<h2>Invitation</h2>}>
        <h1 className="display" style={{ fontSize: 30, fontWeight: 400, marginBottom: 12 }}>
          {inv.status === "expired" ? "This invitation has expired" : inv.status === "accepted" ? "This invitation has been used" : inv.status === "revoked" ? "This invitation was withdrawn" : "Invitation not found"}
        </h1>
        <p className="small ink2">
          {inv.status === "accepted" ? "If it was you who accepted it, sign in to continue." : "Ask the administrator of your organization to send you a new invitation."}
        </p>
        {message ? (
          <div className="notice mt-3" data-tone="bad" role="alert">
            {message}
          </div>
        ) : null}
        <p className="small mt-6">
          <Link className="link" href="/login">
            Go to sign in
          </Link>
        </p>
      </AuthFrame>
    );
  }

  const signedInAsInvitee = session && session.account.email.toLowerCase() === inv.email!.toLowerCase();
  return (
    <AuthFrame
      side={
        <>
          <h2>You’ve been invited to {inv.orgName}.</h2>
          <p className="mt-3" style={{ color: "#b5bab4", maxWidth: "40ch" }}>
            {inv.inviter} invited you to join as {inv.roleName}. Your role decides what you can see and approve.
          </p>
        </>
      }
    >
      <h1 className="display" style={{ fontSize: 30, fontWeight: 400, marginBottom: 6 }}>
        Join {inv.orgName}
      </h1>
      <p className="small ink2" style={{ marginBottom: 20 }}>
        This invitation is for <strong>{inv.email}</strong>. Sign in with the Google account for that address. It expires {new Date(inv.expiresAt!).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.
      </p>
      {message ? (
        <div className="notice" data-tone="bad" role="alert" style={{ marginBottom: 16 }}>
          {message}
          {session && !signedInAsInvitee ? ` You’re signed in as ${session.account.email}.` : ""}
        </div>
      ) : null}
      {signedInAsInvitee ? (
        <form action={acceptInvitationAction}>
          <input type="hidden" name="token" value={token} />
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>
            Accept and join {inv.orgName}
          </button>
        </form>
      ) : (
        <>
          {!configured ? (
            <div className="notice" data-tone="bad" role="alert" style={{ marginBottom: 16 }}>
              {AUTH_ERRORS.not_configured}
            </div>
          ) : null}
          <GoogleButton invite={token} hint={inv.email} disabled={!configured} label="Accept with Google" />
          {session ? (
            <form action="/auth/signout" method="post" className="mt-3">
              <button type="submit" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0 }}>
                Sign out of {session.account.email} first
              </button>
            </form>
          ) : null}
        </>
      )}
    </AuthFrame>
  );
}
