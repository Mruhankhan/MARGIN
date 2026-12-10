"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const EVENT = "margin:flash";
const COOKIE = "margin_flash";

/** Shows a confirmation that would otherwise be lost, because its form closed or the page changed. */
export function flash(message: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: message }));
}

function takeCookie(): string | null {
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE}=`));
  if (!hit) return null;
  document.cookie = `${COOKIE}=; Max-Age=0; Path=/`;
  try {
    return decodeURIComponent(hit.slice(COOKIE.length + 1)) || null;
  } catch {
    return null;
  }
}

export function Flash() {
  const [message, setMessage] = useState<string | null>(null);
  const pathname = usePathname();
  useEffect(() => {
    const show = (e: Event) => setMessage((e as CustomEvent<string>).detail);
    window.addEventListener(EVENT, show);
    return () => window.removeEventListener(EVENT, show);
  }, []);
  useEffect(() => {
    // A server action that redirected leaves its confirmation in a short-lived cookie.
    const fromServer = takeCookie();
    if (fromServer) setMessage(fromServer);
  }, [pathname]);
  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(() => setMessage(null), 5000);
    return () => window.clearTimeout(t);
  }, [message]);
  return (
    <div role="status" aria-live="polite">
      {message ? (
        <div className="toast">
          {message}
        </div>
      ) : null}
    </div>
  );
}
