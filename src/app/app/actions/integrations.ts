"use server";

import { run, str, type ActionResult } from "./result";
import { checkReplies, disconnectMailbox, setDefaultMailbox } from "@/server/services/mail";
import { rateLimit } from "@/server/security/rate-limit";

export async function disconnectMailboxAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await disconnectMailbox(ctx, str(fd, "id"));
    return "Mailbox disconnected. Its stored tokens were deleted. To revoke Margin's access completely, also remove it in your Google or Microsoft account settings.";
  }, ["/app/integrations"]);
}

export async function setDefaultMailboxAction(_: ActionResult | null, fd: FormData) {
  return run(async (ctx) => {
    await setDefaultMailbox(ctx, str(fd, "id"));
    return "Default sending mailbox updated.";
  }, ["/app/integrations"]);
}

export async function checkRepliesAction(): Promise<ActionResult> {
  return run(async (ctx) => {
    await rateLimit(`replies:${ctx.orgId}`, 10, 300);
    const r = await checkReplies(ctx);
    const head = r.stored ? `${r.stored} new supplier message${r.stored === 1 ? "" : "s"} found. Review ${r.stored === 1 ? "it" : "them"} under Inbox.` : "No new supplier messages.";
    return r.errors.length ? `${head} Some mailboxes could not be checked: ${r.errors.join(" ")}` : head;
  }, ["/app"]);
}
