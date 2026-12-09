"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

/** A submit button for plain server-action forms: disabled and marked busy while the action runs, so it can't be pressed twice. */
export function PendingButton({ children, className, disabled, pendingText }: { children: ReactNode; className?: string; disabled?: boolean; pendingText?: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending || disabled} aria-busy={pending}>
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
