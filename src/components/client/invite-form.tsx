"use client";

import { useActionState, useState, type ReactNode } from "react";
import type { ActionResult } from "@/app/app/actions/result";

type Action = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;

/** A form whose success result carries a one-time invitation link, shown with a copy button. */
export function LinkResultForm({ action, children, className }: { action: Action; children: ReactNode; className?: string }) {
  const [state, formAction] = useActionState(action, null);
  const [copied, setCopied] = useState(false);
  const link = state?.ok ? (state.data as { link?: string } | undefined)?.link : undefined;
  return (
    <form action={formAction} className={className}>
      {children}
      {state && !state.ok && state.error ? (
        <div className="notice mt-3" data-tone="bad" role="alert">
          {state.error}
        </div>
      ) : null}
      {state?.ok ? (
        <div className="notice mt-3" data-tone="good" role="status">
          {/* One column: the notice lays its children out in a row, which squeezed the link beside the message. */}
          <div style={{ flex: "1 1 auto", minWidth: 0, display: "grid", gap: 8 }}>
            <div>{state.message}</div>
            {link ? (
              <>
                <input className="input" readOnly value={link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} style={{ width: "100%", minWidth: 0, fontSize: 13 }} />
                <div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      void navigator.clipboard?.writeText(link).then(() => setCopied(true));
                    }}
                  >
                    {copied ? "Copied" : "Copy link"}
                  </button>
                </div>
                <div className="xs">The link works once, only for that email address, and expires in 7 days. It won’t be shown again.</div>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </form>
  );
}
