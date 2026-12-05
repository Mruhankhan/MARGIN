"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/app/app/actions/result";

type Action = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;

/**
 * Wraps a server action. Shows pending state, the error returned by the server
 * (permission, validation, policy) and a success message. Never optimistic:
 * every state change is confirmed by the server.
 */
export function ActionForm({
  action,
  children,
  className,
  confirm,
  resetOnSuccess,
  inline,
  showMessage = true,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  confirm?: string;
  resetOnSuccess?: boolean;
  inline?: boolean;
  showMessage?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
    if (state?.ok && state.redirect) router.push(state.redirect);
  }, [state, resetOnSuccess, router]);
  return (
    <form
      ref={ref}
      action={formAction}
      className={className}
      style={inline ? { display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" } : undefined}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
      {state && !state.ok && state.error ? (
        <div className="notice mt-3" data-tone="bad" role="alert" style={inline ? { flexBasis: "100%" } : undefined}>
          <span>{state.error}</span>
        </div>
      ) : null}
      {showMessage && state?.ok && state.message ? (
        <div className="notice mt-3" data-tone="good" role="status" style={inline ? { flexBasis: "100%" } : undefined}>
          <span>{state.message}</span>
        </div>
      ) : null}
    </form>
  );
}

export function Submit({ children, variant = "primary", size, pendingText, name, value, disabled, title }: { children: ReactNode; variant?: "primary" | "default" | "danger" | "ghost"; size?: "sm"; pendingText?: string; name?: string; value?: string; disabled?: boolean; title?: string }) {
  const { pending } = useFormStatus();
  const cls = `btn ${variant === "primary" ? "btn-primary" : variant === "danger" ? "btn-danger" : variant === "ghost" ? "btn-ghost" : ""} ${size === "sm" ? "btn-sm" : ""}`;
  return (
    <button type="submit" className={cls} disabled={pending || disabled} aria-busy={pending} name={name} value={value} title={title}>
      {pending ? pendingText ?? "Working…" : children}
    </button>
  );
}

/** A disclosure that reveals a form in place. */
export function Reveal({ label, children, variant = "default", size }: { label: string; children: ReactNode; variant?: "primary" | "default" | "ghost"; size?: "sm" }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" className={`btn ${variant === "primary" ? "btn-primary" : variant === "ghost" ? "btn-ghost" : ""} ${size === "sm" ? "btn-sm" : ""}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? "Cancel" : label}
      </button>
      {open ? <div className="mt-3">{children}</div> : null}
    </div>
  );
}
