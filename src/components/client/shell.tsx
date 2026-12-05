"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui";
import { runCommandAction } from "@/app/app/actions/other";
import type { ActionResult } from "@/app/app/actions/result";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  count?: number;
  tone?: "warn";
}

export function SideNav({ groups }: { groups: { label: string; items: NavItem[] }[] }) {
  const path = usePathname();
  const current = (href: string) => (href === "/app" ? path === "/app" : path === href || path.startsWith(href + "/"));
  return (
    <nav aria-label="Main" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {groups.map((g) => (
        <div key={g.label} className="side-group">
          <div className="side-group-label">{g.label}</div>
          {g.items.map((i) => (
            <Link key={i.href} href={i.href} className="side-link" aria-current={current(i.href) ? "page" : undefined}>
              <Icon name={i.icon} size={15} />
              {i.label}
              {i.count ? (
                <span className="side-count" data-tone={i.tone}>
                  {i.count}
                </span>
              ) : null}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Opens and closes the sidebar on narrow screens; closes on navigation. */
export function ShellFrame({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const h = () => setOpen((o) => !o);
    window.addEventListener("meridian:nav", h);
    return () => window.removeEventListener("meridian:nav", h);
  }, []);
  return (
    <div className="shell" data-nav={open ? "open" : "closed"}>
      {children}
      {open ? <div className="scrim" style={{ zIndex: 40 }} onClick={() => setOpen(false)} aria-hidden="true" /> : null}
    </div>
  );
}

export function MenuButton() {
  return (
    <button type="button" className="btn btn-ghost btn-icon menu-toggle" aria-label="Open navigation" onClick={() => window.dispatchEvent(new Event("meridian:nav"))}>
      <Icon name="menu" />
    </button>
  );
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  }, []);
  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("meridian-theme", next);
    } catch {}
  }
  return (
    <button type="button" className="btn btn-ghost btn-icon" onClick={toggle} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} title={theme === "dark" ? "Light theme" : "Dark theme"}>
      <Icon name={theme === "dark" ? "sun" : "moon"} />
    </button>
  );
}

export function TopSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form
      className="topbar-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim().length >= 2) router.push(`/app/search?q=${encodeURIComponent(q.trim())}`);
      }}
    >
      <Icon name="search" size={14} />
      <input type="search" placeholder="Search suppliers, requests, contracts" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
    </form>
  );
}

interface Step {
  agent: string;
  title: string;
  output: string;
  status?: string;
}
interface RunData {
  runId: string;
  summary: string;
  link: string | null;
  steps: Step[];
  provider: string;
  intent: { interpretation: string };
}

const SUGGESTIONS = [
  "Find three suppliers for aluminum enclosures",
  "Compare the proposals for the aluminum enclosures",
  "Negotiate with Supplier B",
  "Review contracts expiring in the next 90 days",
  "Identify savings opportunities",
  "Find suppliers with the best delivery reliability",
];

const AGENT_NAMES: Record<string, string> = {
  orchestrator: "Procurement Orchestrator",
  research: "Supplier Research Agent",
  sourcing: "Sourcing Agent",
  proposal: "Proposal Analysis Agent",
  negotiation: "Negotiation Agent",
  contract: "Contract Intelligence Agent",
  relationship: "Supplier Relationship Agent",
  opportunity: "Opportunity Detection Agent",
  compliance: "Compliance & Policy Agent",
};

export function CommandPalette({ canRun, llm }: { canRun: boolean; llm: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(runCommandAction, null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 0);
  }, [open]);
  const data = state?.ok ? (state.data as RunData) : null;
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Icon name="spark" size={14} />
        <span className="hide-sm">Ask Meridian</span>
        <span className="kbd hide-sm">⌘K</span>
      </button>
      {open ? (
        <>
          <div className="scrim" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="dialog" role="dialog" aria-modal="true" aria-label="Ask Meridian">
            <form action={action} className="command-input">
              <Icon name="spark" />
              <input ref={input} name="command" value={text} onChange={(e) => setText(e.target.value)} placeholder="Tell Meridian what you need" aria-label="Command" disabled={!canRun} maxLength={1000} />
              <button type="submit" className="btn btn-primary btn-sm" disabled={pending || !canRun || text.trim().length < 4}>
                {pending ? "Working…" : "Run"}
              </button>
            </form>
            <div style={{ maxHeight: "60vh", overflowY: "auto" }}>
              {!canRun ? (
                <div className="panel-body">
                  <div className="notice" data-tone="warn">
                    Your role can&apos;t run AI commands. Ask an administrator for the agents.run permission.
                  </div>
                </div>
              ) : state && !state.ok ? (
                <div className="panel-body">
                  <div className="notice" data-tone="bad" role="alert">
                    {state.error}
                  </div>
                </div>
              ) : data ? (
                <div className="panel-body">
                  <p className="small muted">{data.intent.interpretation}</p>
                  <ol className="steps mt-3">
                    {data.steps.map((s, i) => (
                      <li key={i} data-status={s.status}>
                        <div>
                          <div className="strong">{s.title}</div>
                          <div className="small ink2">{s.output}</div>
                          <div className="xs muted">{AGENT_NAMES[s.agent] ?? s.agent}</div>
                        </div>
                      </li>
                    ))}
                  </ol>
                  <div className="notice mt-3" data-tone="info">
                    <span>{data.summary}</span>
                  </div>
                  <div className="row-between mt-3">
                    <span className="xs muted">Language understanding: {data.provider === "anthropic" ? "Claude" : "deterministic rules"}. Logged as run {data.runId}.</span>
                    {data.link ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          setOpen(false);
                          router.push(data.link!);
                        }}
                      >
                        Open result
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <ul className="command-suggest" aria-label="Suggestions">
                  {SUGGESTIONS.map((s) => (
                    <li key={s}>
                      <button
                        type="button"
                        onClick={() => {
                          setText(s);
                          input.current?.focus();
                        }}
                      >
                        {s}
                      </button>
                    </li>
                  ))}
                  <li className="xs muted" style={{ padding: "8px 12px" }}>
                    Language understanding: {llm}. Every step is checked against your policies; nothing is sent or committed from here.
                  </li>
                </ul>
              )}
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}
