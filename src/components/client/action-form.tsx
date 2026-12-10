"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/app/app/actions/result";
import { flash } from "./flash";

type Action = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;

/** Whether the surrounding ActionForm is waiting for the server. */
const PendingContext = createContext(false);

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
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  const router = useRouter();
  useEffect(() => {
    // After a success the form starts fresh (fields go back to their saved defaults); after a refusal it keeps what was typed.
    if (state?.ok && (resetOnSuccess ?? true)) ref.current?.reset();
    if (state?.ok && state.redirect) router.push(state.redirect);
  }, [state, resetOnSuccess, router]);
  // A success often closes the form that showed it (a panel that disappears once done).
  // If that happens, hand the confirmation to the page-level notice so it isn't lost.
  const lastSuccess = useRef<{ message: string; at: number } | null>(null);
  useEffect(() => {
    lastSuccess.current = showMessage && state?.ok && state.message && !state.redirect ? { message: state.message, at: Date.now() } : null;
  }, [state, showMessage]);
  useEffect(
    () => () => {
      const last = lastSuccess.current;
      if (last && Date.now() - last.at < 10_000) flash(last.message);
    },
    [],
  );
  return (
    <form
      ref={ref}
      className={className}
      style={inline ? { display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" } : undefined}
      onSubmit={(e) => {
        // Submitted by hand rather than through <form action>: React resets an action form after every
        // submission, which wiped what people typed whenever the server refused it. The pressed button's
        // name and value are included (approve or reject, a status), and a second submit while waiting is ignored.
        e.preventDefault();
        if (pending) return;
        if (confirm && !window.confirm(confirm)) return;
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const fd = new FormData(e.currentTarget, submitter && submitter.form === e.currentTarget ? submitter : undefined);
        startTransition(() => formAction(fd));
      }}
    >
      <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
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
  const formPending = useFormStatus().pending;
  const pending = useContext(PendingContext) || formPending;
  const cls = `btn ${variant === "primary" ? "btn-primary" : variant === "danger" ? "btn-danger" : variant === "ghost" ? "btn-ghost" : ""} ${size === "sm" ? "btn-sm" : ""}`;
  return (
    <button
      type="submit"
      className={cls}
      disabled={pending || disabled}
      aria-busy={pending}
      name={name}
      value={value}
      title={title}
      onClick={(e) => {
        // A form action's data doesn't reliably include which button was pressed, so when the
        // button carries a choice (approve or reject, a status), copy it into a hidden field first.
        if (!name) return;
        const form = e.currentTarget.form;
        if (!form) return;
        let field = form.querySelector<HTMLInputElement>(`input[type="hidden"][data-submitter="${name}"]`);
        if (!field) {
          field = document.createElement("input");
          field.type = "hidden";
          field.name = name;
          field.dataset.submitter = name;
          form.appendChild(field);
        }
        field.value = value ?? "";
      }}
    >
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
