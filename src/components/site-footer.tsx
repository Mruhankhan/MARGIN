import Link from "next/link";
import { Wordmark } from "@/components/brand";

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="site-wrap">
        <div className="footer-mast">
          <Link href="/" aria-label="Margin home" className="footer-mark">
            <Wordmark size={44} />
          </Link>
          <p className="footer-line">AI commercial operations, with a person approving every commitment.</p>
        </div>
        <div className="footer-grid">
          <nav aria-labelledby="footer-product">
            <h2 id="footer-product">Product</h2>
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
          </nav>
          <nav aria-labelledby="footer-trust">
            <h2 id="footer-trust">Trust</h2>
            <ul>
              <li>
                <Link href="/#security">Security and oversight</Link>
              </li>
              <li>
                <Link href="/#solutions">Use cases</Link>
              </li>
            </ul>
          </nav>
          <nav aria-labelledby="footer-start">
            <h2 id="footer-start">Get started</h2>
            <ul>
              <li>
                <Link href="/login">Sign in</Link>
              </li>
              <li>
                <Link href="/signup">Create a workspace</Link>
              </li>
            </ul>
          </nav>
        </div>
        <p className="footer-legal">
          Companies and figures in the product previews on this site are illustrative examples. © {new Date().getFullYear()} Margin.
        </p>
      </div>
    </footer>
  );
}
