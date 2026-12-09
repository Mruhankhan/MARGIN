"use client";

import "./globals.css";
import "@/styles/app.css";
import "@/styles/site.css";

/** Last resort when the root layout itself fails: renders its own document. */
export default function GlobalError({ reset, error }: { reset: () => void; error: Error & { digest?: string } }) {
  return (
    <html lang="en">
      <body>
        <main className="nf">
          <div className="nf-inner">
            <h1>Margin is having trouble</h1>
            <p>The page couldn&apos;t load. Nothing was changed. Try again in a moment; reference {error.digest ?? "unavailable"}.</p>
            <button type="button" className="btn btn-primary" onClick={reset}>
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
