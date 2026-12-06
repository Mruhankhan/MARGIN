import Link from "next/link";
import "@/styles/app.css";
import "@/styles/site.css";

export default function NotFound() {
  return (
    <main className="nf">
      <div className="nf-inner">
        <h1>Page not found</h1>
        <p>The address may be mistyped, or the page has moved.</p>
        <Link className="btn btn-primary" href="/">
          Go to the Margin home page
        </Link>
      </div>
    </main>
  );
}
