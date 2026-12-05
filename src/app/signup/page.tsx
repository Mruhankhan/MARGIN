import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthFrame, AUTH_ERRORS, GoogleButton } from "@/components/auth";
import { getSession } from "@/server/auth/session";
import { configuredIntegrations } from "@/server/config";

export const metadata = { title: "Create your organization" };
export const dynamic = "force-dynamic";

export default async function SignupPage() {
  const session = await getSession();
  if (session) redirect("/onboarding");
  const configured = configuredIntegrations().googleSignIn;
  return (
    <AuthFrame
      side={
        <>
          <h2>Set up your procurement workspace.</h2>
          <ol className="auth-steps mt-6">
            <li>Sign in with Google.</li>
            <li>Describe your company and set approval limits.</li>
            <li>Invite your team and add your suppliers.</li>
          </ol>
        </>
      }
    >
      <h1 className="display" style={{ fontSize: 34, fontWeight: 400, marginBottom: 8 }}>
        Create your organization
      </h1>
      <p className="small ink2" style={{ marginBottom: 24 }}>
        You’ll be the first administrator. Your workspace starts empty and is visible only to people you invite.
      </p>
      {!configured ? (
        <div className="notice" data-tone="bad" role="alert" style={{ marginBottom: 16 }}>
          {AUTH_ERRORS.not_configured}
        </div>
      ) : null}
      <GoogleButton returnTo="/onboarding" disabled={!configured} label="Sign up with Google" />
      <p className="small ink2 mt-6">
        Already have an account?{" "}
        <Link className="link" href="/login">
          Sign in
        </Link>
      </p>
    </AuthFrame>
  );
}
