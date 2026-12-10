"use server";

import { appUrl } from "@/server/config";
import { inviteMember, renewInvitation, revokeInvitation, setMemberStatus, updateMember } from "@/server/services/members";
import { completeOnboarding, updateOrganizationProfile } from "@/server/services/organizations";
import { sendInvitationEmail } from "@/server/services/mail";
import { rateLimit } from "@/server/security/rate-limit";
import { run, str, type ActionResult } from "./result";
import { assertCan } from "@/server/services/context";

async function deliver(ctx: Parameters<typeof sendInvitationEmail>[0], email: string, token: string, expiresAt: string) {
  const link = `${appUrl()}/invite/${token}`;
  const sent = await sendInvitationEmail(ctx, { to: email, link, expiresAt });
  return {
    message: sent.ok ? `Invitation emailed to ${email} from ${sent.from}.` : `Invitation created for ${email}. ${sent.reason} Copy the link below and send it yourself.`,
    data: { link, emailed: sent.ok },
  };
}

export async function inviteMemberAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    // Permission first, so someone without it is told so rather than spending the invitation allowance.
    assertCan(ctx, "members.manage");
    await rateLimit(`invite:${ctx.userId}`, 30, 3600);
    const email = str(fd, "email");
    const inv = await inviteMember(ctx, { email, role: str(fd, "role"), approvalLimit: str(fd, "approvalLimit") || 0, title: str(fd, "title") });
    const out = await deliver(ctx, email.toLowerCase(), inv.token, inv.expiresAt);
    return inv.replaced ? { ...out, message: `${out.message} This replaces the earlier invitation to ${email.toLowerCase()}; its link no longer works.` } : out;
  }, ["/app/people", "/app/setup"]);
}

export async function renewInvitationAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    // Permission first, so someone without it is told so rather than spending the invitation allowance.
    assertCan(ctx, "members.manage");
    await rateLimit(`invite:${ctx.userId}`, 30, 3600);
    const inv = await renewInvitation(ctx, str(fd, "id"));
    return deliver(ctx, str(fd, "email"), inv.token, inv.expiresAt);
  }, ["/app/people"]);
}

export async function revokeInvitationAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    await revokeInvitation(ctx, str(fd, "id"));
    return "Invitation withdrawn. The link no longer works.";
  }, ["/app/people"]);
}

export async function updateMemberAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    await updateMember(ctx, str(fd, "id"), { role: str(fd, "role"), approvalLimit: str(fd, "approvalLimit") || 0, title: str(fd, "title") });
    return "Access updated.";
  }, ["/app/people"]);
}

export async function setMemberStatusAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    const status = str(fd, "status") as "active" | "suspended" | "removed";
    if (!["active", "suspended", "removed"].includes(status)) return "Nothing changed.";
    await setMemberStatus(ctx, str(fd, "id"), status);
    return status === "active" ? "Member reactivated." : status === "suspended" ? "Member suspended. They lost access immediately." : "Member removed. Their history stays in the audit log.";
  }, ["/app/people"]);
}

export async function updateOrganizationAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    await updateOrganizationProfile(ctx, { name: str(fd, "name"), industry: str(fd, "industry"), companySize: str(fd, "companySize"), country: str(fd, "country"), website: str(fd, "website") });
    return "Company profile saved.";
  }, ["/app"]);
}

export async function completeSetupAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  void fd;
  return run(async (ctx) => {
    await completeOnboarding(ctx);
    return { message: "Setup complete.", redirect: "/app" };
  }, ["/app"]);
}
