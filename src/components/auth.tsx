import Link from "next/link";
import "@/styles/app.css";
import "@/styles/site.css";
import { Wordmark } from "@/components/brand";

/** Two-column frame shared by sign-in, onboarding and invitation pages. */
export function AuthFrame({ side, children }: { side: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-side">
        <Link href="/" aria-label="Margin home" style={{ color: "inherit" }}>
          <Wordmark size={22} inverse />
        </Link>
        <div>{side}</div>
        <p className="xs" style={{ color: "#8d958f" }}>
          Margin never asks for your Google password and never stores one.
        </p>
      </aside>
      <main className="auth-main" id="main">
        <div className="auth-card">{children}</div>
      </main>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** "Continue with Google": a plain link to the sign-in route, so it works without JavaScript. */
export function GoogleButton({ invite, returnTo, hint, disabled, label = "Continue with Google" }: { invite?: string; returnTo?: string; hint?: string; disabled?: boolean; label?: string }) {
  const q = new URLSearchParams();
  if (invite) q.set("invite", invite);
  if (returnTo) q.set("returnTo", returnTo);
  if (hint) q.set("hint", hint);
  const href = `/auth/google/start${q.size ? `?${q}` : ""}`;
  return (
    <a className="gbtn" href={disabled ? undefined : href} aria-disabled={disabled || undefined} rel="nofollow">
      <GoogleMark />
      <span>{label}</span>
    </a>
  );
}

export const AUTH_ERRORS: Record<string, string> = {
  session_expired: "Your session has ended. Sign in again to continue.",
  oauth_cancelled: "Google sign-in was cancelled. Nothing was changed.",
  oauth_failed: "Google sign-in couldn't be completed. Try again.",
  oauth_state: "The sign-in attempt expired or came from another browser tab. Start again from this page.",
  email_unverified: "Your Google account's email address isn't verified. Verify it with Google, then try again.",
  account_conflict: "This email address is already linked to a different Google account. Sign in with that account, or contact your administrator.",
  account_disabled: "This account has been disabled. Contact your administrator.",
  not_configured: "Google sign-in isn't configured on this deployment yet. The administrator needs to set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
  provider_unavailable: "Google sign-in is unreachable right now. Try again in a minute.",
  rate_limited: "Too many sign-in attempts from your network. Wait a few minutes and try again.",
};
