import "server-only";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { requireCtx } from "@/server/auth/session";
import { ForbiddenError, NotFoundError, ValidationError, type Ctx } from "@/server/services/context";
import { InvalidTransitionError } from "@/server/domain/negotiation";
import { RateLimitError } from "@/server/security/rate-limit";
import { InvitationError } from "@/server/services/members";
import { log } from "@/server/log";

export interface ActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  redirect?: string;
  data?: unknown;
}

type Out = void | string | { message?: string; redirect?: string; data?: unknown };

/**
 * Runs a server action with the authenticated context. Known domain errors become
 * user-facing messages; anything else is logged and reported generically.
 */
export async function run(fn: (ctx: Ctx) => Out | Promise<Out>, revalidate: string[] = []): Promise<ActionResult> {
  const ctx = await requireCtx();
  let goTo: string | undefined;
  try {
    const out = await fn(ctx);
    for (const p of revalidate) revalidatePath(p, "layout");
    if (typeof out === "string") return { ok: true, message: out };
    if (!out?.redirect) return { ok: true, ...(out ?? {}) };
    goTo = out.redirect;
    if (out.message) {
      // The page changes, so the confirmation travels in a short-lived cookie the app shell shows once.
      (await cookies()).set("margin_flash", encodeURIComponent(out.message), { path: "/", maxAge: 30, sameSite: "lax", secure: process.env.NODE_ENV === "production", httpOnly: false });
    }
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof ValidationError || err instanceof NotFoundError || err instanceof InvalidTransitionError || err instanceof RateLimitError || err instanceof InvitationError) {
      return { ok: false, error: err.message };
    }
    if ((err as { code?: string })?.code === "23505") {
      // Two submissions raced into a unique constraint: the first one won, so this one is a duplicate.
      return { ok: false, error: "That already exists. Refresh the page to see it." };
    }
    log.error("server action failed", err, { orgId: ctx.orgId, userId: ctx.userId });
    return { ok: false, error: "Something went wrong on the server. Try again; if it keeps happening, contact your administrator." };
  }
  // Navigate on the server, outside the try block (redirect works by throwing).
  redirect(goTo as string);
}

export const str = (fd: FormData, k: string) => {
  // An action posted without form data (a malformed or hand-made request) reads as empty fields, so validation refuses it.
  if (typeof (fd as { get?: unknown })?.get !== "function") return "";
  return String(fd.get(k) ?? "").trim();
};
export const opt = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v === "" ? undefined : v;
};
export const list = (fd: FormData, k: string) => (typeof (fd as { getAll?: unknown })?.getAll === "function" ? fd.getAll(k) : []).map(String).map((s) => s.trim()).filter(Boolean);
export const bool = (fd: FormData, k: string) => str(fd, k) === "on" || str(fd, k) === "true";
