import Link from "next/link";
import "@/styles/app.css";
import "@/styles/site.css";
import { Wordmark } from "@/components/brand";
import { DemoRequestForm } from "@/components/client/public-forms";
import { requestDemoAction } from "@/app/app/actions/public";

export const metadata = { title: "Request a demo" };

export default function DemoPage() {
  return (
    <div className="auth">
      <aside className="auth-side">
        <Link href="/" aria-label="Meridian home" style={{ color: "inherit" }}>
          <Wordmark size={22} inverse />
        </Link>
        <div>
          <h2>Bring one category of spend. We’ll show you what Meridian finds.</h2>
          <ul className="mt-4" style={{ color: "#b5bab4", paddingLeft: 18, display: "grid", gap: 8, maxWidth: "42ch" }}>
            <li>A walkthrough of the negotiation workspace and approval flow</li>
            <li>How policies, roles and the emergency stop are set up</li>
            <li>What a pilot on your own data would involve</li>
          </ul>
        </div>
        <p className="xs" style={{ color: "#8d958f" }}>
          Prefer to look around first?{" "}
          <Link href="/login" style={{ color: "#e9e8e2", textDecoration: "underline" }}>
            Open the demonstration workspace
          </Link>
        </p>
      </aside>
      <main className="auth-main" id="main">
        <div className="auth-card">
          <h1 className="display" style={{ fontSize: 34, fontWeight: 400, marginBottom: 8 }}>
            Request a demo
          </h1>
          <p className="small ink2" style={{ marginBottom: 20 }}>
            Your request is stored in this deployment’s database. No email is sent automatically.
          </p>
          <DemoRequestForm action={requestDemoAction} />
        </div>
      </main>
    </div>
  );
}
