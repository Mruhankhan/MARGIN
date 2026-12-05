import Link from "next/link";

export default function NotFound() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <div style={{ maxWidth: 420, textAlign: "center" }}>
        <h1 className="display" style={{ fontSize: 34 }}>Page not found</h1>
        <p style={{ color: "var(--ink-2)", margin: "10px 0 20px" }}>The address may be mistyped, or the page has moved.</p>
        <Link href="/" style={{ color: "var(--forest)" }}>
          Go to the Meridian home page
        </Link>
      </div>
    </main>
  );
}
