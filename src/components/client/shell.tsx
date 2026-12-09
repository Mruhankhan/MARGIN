"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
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
    <nav aria-label="Main" className="side-nav">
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
    window.addEventListener("margin:nav", h);
    return () => window.removeEventListener("margin:nav", h);
  }, []);
  // Tell the menu button the drawer's state; while open, Escape closes it and focus moves into it.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("margin:nav-state", { detail: open }));
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      document.querySelector<HTMLElement>(".menu-toggle")?.focus();
    };
    window.addEventListener("keydown", onKey);
    const t = window.setTimeout(() => document.querySelector<HTMLElement>("#app-sidebar a")?.focus(), 50);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(t);
    };
  }, [open]);
  // A tap on any link in the drawer closes it, including the link to the page already open.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.("#app-sidebar a")) setOpen(false);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [open]);
  // The Help and account menus are <details>: close them on Escape, on a click elsewhere, and when the other opens.
  useEffect(() => {
    const menus = () => Array.from(document.querySelectorAll<HTMLDetailsElement>("details.help-menu, details.user-menu"));
    const onDown = (e: PointerEvent) => {
      for (const d of menus()) if (d.open && !d.contains(e.target as Node)) d.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      for (const d of menus()) {
        if (d.open) {
          d.open = false;
          d.querySelector<HTMLElement>("summary")?.focus();
        }
      }
    };
    const onToggle = (e: Event) => {
      const t = e.target as HTMLDetailsElement;
      if (t.open) for (const d of menus()) if (d !== t) d.open = false;
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    document.addEventListener("toggle", onToggle, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("toggle", onToggle, true);
    };
  }, []);
  return (
    <div className="shell" data-nav={open ? "open" : "closed"}>
      {children}
      {open ? <div className="scrim" style={{ zIndex: 350 }} onClick={() => setOpen(false)} aria-hidden="true" /> : null}
    </div>
  );
}

export function MenuButton() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const h = (e: Event) => setOpen(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener("margin:nav-state", h);
    return () => window.removeEventListener("margin:nav-state", h);
  }, []);
  return (
    <button
      type="button"
      className="btn btn-ghost btn-icon menu-toggle"
      aria-label={open ? "Close navigation" : "Open navigation"}
      aria-expanded={open}
      aria-controls="app-sidebar"
      onClick={() => window.dispatchEvent(new Event("margin:nav"))}
    >
      <Icon name={open ? "x" : "menu"} />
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
      localStorage.setItem("margin-theme", next);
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
      <Link href="/app/search" className="btn btn-ghost btn-icon topbar-search-link" aria-label="Search">
        <Icon name="search" />
      </Link>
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
        // The guided tour owns the screen while it runs.
        if (document.querySelector(".tour")) return;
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
      <button type="button" className="btn btn-ask" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Icon name="spark" size={14} />
        <span className="hide-sm">Ask Margin</span>
        <span className="kbd hide-sm">⌘K</span>
      </button>
      {open
        ? // Rendered on <body>: the top bar's backdrop blur would otherwise confine the backdrop to the bar.
          createPortal(
        <>
          <div className="scrim" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="dialog" role="dialog" aria-modal="true" aria-label="Ask Margin">
            <form action={action} className="command-input">
              <Icon name="spark" />
              <input ref={input} name="command" value={text} onChange={(e) => setText(e.target.value)} placeholder="Tell Margin what you need" aria-label="Command" disabled={!canRun} maxLength={1000} />
              <button type="submit" className="btn btn-primary btn-sm" disabled={pending || !canRun || text.trim().length < 4}>
                {pending ? "Working…" : "Run"}
              </button>
              <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Close Ask Margin" onClick={() => setOpen(false)}>
                <Icon name="x" size={14} />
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
        </>,
            document.body,
          )
        : null}
    </>
  );
}
