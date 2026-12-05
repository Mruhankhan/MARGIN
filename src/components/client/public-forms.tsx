"use client";

import { useActionState, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import type { PublicResult } from "@/app/app/actions/public";

type Action = (prev: PublicResult | null, fd: FormData) => Promise<PublicResult>;

function SubmitButton({ children, pendingText }: { children: React.ReactNode; pendingText: string }) {
  const { pending } = useFormStatus();
  return (
    <button className="btn btn-primary btn-lg" type="submit" disabled={pending} aria-disabled={pending} style={{ width: "100%" }}>
      {pending ? pendingText : children}
    </button>
  );
}

const DEMO_ACCOUNTS = [
  { email: "dana@halden.example", name: "Dana Okafor", role: "Procurement manager, approves up to $250,000" },
  { email: "sam@halden.example", name: "Sam Reyes", role: "Buyer, cannot approve commitments" },
  { email: "priya@halden.example", name: "Priya Shah", role: "Finance approver, up to $2,000,000" },
  { email: "alex@halden.example", name: "Alex Morgan", role: "Administrator" },
];

export function SignInForm({ action, next }: { action: Action; next: string }) {
  const [state, formAction] = useActionState(action, null);
  const [email, setEmail] = useState("dana@halden.example");
  const pw = useRef<HTMLInputElement>(null);
  return (
    <>
      <form action={formAction} className="stack" noValidate>
        <input type="hidden" name="next" value={next} />
        <label className="field">
          <span className="field-label">Work email</span>
          <input className="input" name="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <input ref={pw} className="input" name="password" type="password" autoComplete="current-password" required />
        </label>
        {state?.error ? (
          <div className="notice" data-tone="bad" role="alert">
            {state.error}
          </div>
        ) : null}
        <SubmitButton pendingText="Signing in">Sign in</SubmitButton>
      </form>
      <div className="mt-6">
        <h2 className="small strong">Demonstration accounts</h2>
        <p className="xs ink2 mt-1">
          Every account uses the password <code>meridian-demo</code>. Pick one to fill in the email.
        </p>
        <ul className="list-plain mt-2" style={{ display: "grid", gap: 6 }}>
          {DEMO_ACCOUNTS.map((a) => (
            <li key={a.email}>
              <button
                type="button"
                className="acct"
                aria-pressed={email === a.email}
                onClick={() => {
                  setEmail(a.email);
                  if (pw.current && !pw.current.value) pw.current.value = "meridian-demo";
                  pw.current?.focus();
                }}
              >
                <span className="strong small">{a.name}</span>
                <span className="xs ink2">{a.role}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

export function DemoRequestForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, null);
  if (state?.ok) {
    return (
      <div className="notice" data-tone="good" role="status">
        <div>
          <div className="notice-title">Request received</div>
          {state.message}
        </div>
      </div>
    );
  }
  return (
    <form action={formAction} className="stack">
      <label className="field">
        <span className="field-label">Your name</span>
        <input className="input" name="name" autoComplete="name" required minLength={2} maxLength={100} />
      </label>
      <label className="field">
        <span className="field-label">Company</span>
        <input className="input" name="company" autoComplete="organization" required minLength={2} maxLength={120} />
      </label>
      <label className="field">
        <span className="field-label">Work email</span>
        <input className="input" name="email" type="email" autoComplete="email" required maxLength={200} />
      </label>
      <label className="field">
        <span className="field-label">Company size</span>
        <select className="select" name="companySize" defaultValue="">
          <option value="">Prefer not to say</option>
          <option>Under 50 people</option>
          <option>50 to 250 people</option>
          <option>250 to 1,000 people</option>
          <option>More than 1,000 people</option>
        </select>
      </label>
      <label className="field">
        <span className="field-label">What would you like Meridian to handle?</span>
        <textarea className="textarea" name="message" rows={4} maxLength={2000} placeholder="For example, renegotiating machined parts with three incumbent suppliers." />
      </label>
      {state?.error ? (
        <div className="notice" data-tone="bad" role="alert">
          {state.error}
        </div>
      ) : null}
      <SubmitButton pendingText="Sending request">Request a demo</SubmitButton>
    </form>
  );
}
