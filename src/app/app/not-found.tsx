import Link from "next/link";

export default function NotFound() {
  return (
    <div className="panel">
      <div className="empty">
        <div className="empty-title">That record isn&apos;t in your workspace</div>
        <p>It may have been removed, or it belongs to another organization. Records are only visible inside the workspace that owns them.</p>
        <Link className="btn" href="/app">
          Back to the Command Center
        </Link>
      </div>
    </div>
  );
}
