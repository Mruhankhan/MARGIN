"use client";

export default function AppError({ reset, error }: { reset: () => void; error: Error & { digest?: string } }) {
  return (
    <div className="panel">
      <div className="empty">
        <div className="empty-title">This page couldn&apos;t load</div>
        <p>The server ran into a problem. Nothing was changed. Try again, and if it keeps happening, share reference {error.digest ?? "unavailable"} with your administrator.</p>
        <button type="button" className="btn btn-primary" onClick={reset}>
          Try again
        </button>
      </div>
    </div>
  );
}
