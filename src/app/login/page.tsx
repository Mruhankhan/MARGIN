import Link from "next/link";
import { redirect } from "next/navigation";
import "@/styles/app.css";
import "@/styles/site.css";
import { Wordmark } from "@/components/brand";
import { SignInForm } from "@/components/client/public-forms";
import { signInAction } from "@/app/app/actions/public";
import { getCtx } from "@/server/auth/session";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next = "/app" } = await searchParams;
  if (await getCtx()) redirect("/app");
  return (
    <div className="auth">
      <aside className="auth-side">
        <Link href="/" aria-label="Meridian home" style={{ color: "inherit" }}>
          <Wordmark size={22} inverse />
        </Link>
        <div>
          <h2>A person approves every commitment.</h2>
          <p className="mt-3" style={{ color: "#b5bab4", maxWidth: "40ch" }}>
            The demonstration workspace belongs to Halden Fabrication Co., a fictional manufacturer. Sign in as different people to see how roles and approval limits change what you can do.
          </p>
        </div>
        <p className="xs" style={{ color: "#8d958f" }}>
          All companies, people and figures in the demonstration are fictional.
        </p>
      </aside>
      <main className="auth-main" id="main">
        <div className="auth-card">
          <h1 className="display" style={{ fontSize: 34, fontWeight: 400, marginBottom: 20 }}>
            Sign in to Meridian
          </h1>
          <SignInForm action={signInAction} next={next} />
          <p className="small ink2 mt-6">
            New to Meridian?{" "}
            <Link className="link" href="/demo">
              Request a demo
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
