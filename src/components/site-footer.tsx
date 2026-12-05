import Link from "next/link";
import { Wordmark } from "@/components/brand";

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="site-wrap">
        <div className="footer-grid">
          <div>
            <Wordmark size={20} />
            <p className="mt-3" style={{ maxWidth: "34ch" }}>
              AI commercial operations, with a person approving every commitment.
            </p>
          </div>
          <div>
            <h3>Product</h3>
            <ul>
              <li>
                <Link href="/#product">Commercial intelligence engine</Link>
              </li>
              <li>
                <Link href="/#how-it-works">How it works</Link>
              </li>
              <li>
                <Link href="/#pricing">Pricing</Link>
              </li>
            </ul>
          </div>
          <div>
            <h3>Trust</h3>
            <ul>
              <li>
                <Link href="/#security">Security and oversight</Link>
              </li>
              <li>
                <Link href="/#solutions">Use cases</Link>
              </li>
            </ul>
          </div>
          <div>
            <h3>Get started</h3>
            <ul>
              <li>
                <Link href="/login">Sign in</Link>
              </li>
              <li>
                <Link href="/demo">Request a demo</Link>
              </li>
            </ul>
          </div>
        </div>
        <p className="xs mt-6" style={{ color: "var(--ink-3)" }}>
          Companies, people and figures shown on this site and in the demonstration workspace are fictional and for illustration only. © {new Date().getFullYear()} Meridian.
        </p>
      </div>
    </footer>
  );
}
