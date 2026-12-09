"use client";

import Link from "next/link";
import "@/styles/app.css";
import "@/styles/site.css";

/** Errors outside the app (sign-in, onboarding, invitations): the same calm page as "not found". */
export default function RootError({ reset, error }: { reset: () => void; error: Error & { digest?: string } }) {
  return (
    <main className="nf">
      <div className="nf-inner">
        <h1>Something went wrong</h1>
        <p>Margin couldn&apos;t finish loading this page. Nothing was changed. Try again; if it keeps happening, quote reference {error.digest ?? "unavailable"} when you contact support.</p>
        <div className="row wrap">
          <button type="button" className="btn btn-primary" onClick={reset}>
            Try again
          </button>
          <Link className="btn" href="/">
            Go to the home page
          </Link>
        </div>
      </div>
    </main>
  );
}
