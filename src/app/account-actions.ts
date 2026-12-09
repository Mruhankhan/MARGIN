"use server";

import { redirect } from "next/navigation";
import { createSession, getSession, requireSession, selectMembership } from "@/server/auth/session";
import { log } from "@/server/log";
import { safeReturnTo } from "@/server/security/origin";
import { rateLimit, RateLimitError } from "@/server/security/rate-limit";
import { ValidationError } from "@/server/services/context";
import { acceptInvitation, InvitationError } from "@/server/services/members";
import { createOrganization } from "@/server/services/organizations";
import type { ActionResult } from "./app/actions/result";

/** Actions for a signed-in person who may not have an organization selected yet. */

export async function createOrganizationAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireSession();
  let orgId: string;
  try {
    await rateLimit(`create-org:${session.account.id}`, 30, 3600);
    const out = await createOrganization(session.account.id, {
      name: fd.get("name"),
      industry: fd.get("industry"),
      companySize: fd.get("companySize") ?? "",
      country: fd.get("country") ?? "",
      website: fd.get("website") ?? "",
      title: fd.get("title") ?? "",
      approvalLimit: fd.get("approvalLimit") || 0,
      approvalThreshold: fd.get("approvalThreshold") || 0,
      maxTotalPurchase: fd.get("maxTotalPurchase") || 1,
      maxContractValue: fd.get("maxContractValue") || 1,
    });
    await selectMembership(session, out.userId);
    orgId = out.orgId;
  } catch (err) {
    if (err instanceof ValidationError || err instanceof RateLimitError) return { ok: false, error: err.message };
    log.error("create organization failed", err);
    return { ok: false, error: "The organization couldn't be created. Try again." };
  }
  void orgId;
  redirect("/app/setup");
}

export async function selectOrganizationAction(fd: FormData) {
  const session = await requireSession();
  try {
    await selectMembership(session, String(fd.get("userId") ?? ""));
  } catch {
    redirect("/select-organization?error=not_member");
  }
  redirect(safeReturnTo(String(fd.get("returnTo") ?? "")));
}

/** Accepts an invitation while already signed in (the Google flow accepts it otherwise). */
export async function acceptInvitationAction(fd: FormData) {
  const session = await getSession();
  const token = String(fd.get("token") ?? "");
  if (!session) redirect(`/auth/google/start?invite=${encodeURIComponent(token)}`);
  let membership: { userId: string; orgId: string };
  try {
    membership = await acceptInvitation(token, { id: session.account.id, email: session.account.email, name: session.account.name });
  } catch (err) {
    if (err instanceof InvitationError) redirect(`/invite/${encodeURIComponent(token)}?error=${err.code}`);
    throw err;
  }
  await createSession(session.account.id, membership);
  redirect("/app?welcome=1");
}
