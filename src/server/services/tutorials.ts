import "server-only";
import { db } from "@/server/db/client";
import { ValidationError, type Ctx } from "./context";
import { TUTORIALS, isTutorialId, type TutorialId, type TutorialProgress, type TutorialStatus } from "@/shared/tutorials";

const STATUSES: TutorialStatus[] = ["in_progress", "completed", "skipped"];

/** The signed-in member's progress through each tutorial they have started. */
export async function tutorialProgress(ctx: Ctx): Promise<Partial<Record<TutorialId, TutorialProgress>>> {
  const rows = await db().all<{ tutorial: string; status: TutorialStatus; step: number }>(
    "SELECT tutorial, status, step FROM tutorial_progress WHERE org_id = ? AND user_id = ?",
    [ctx.orgId, ctx.userId],
  );
  const out: Partial<Record<TutorialId, TutorialProgress>> = {};
  for (const r of rows) if (isTutorialId(r.tutorial)) out[r.tutorial] = { status: r.status, step: Number(r.step) };
  return out;
}

/** Records where the member is in a tutorial. Only their own progress, in their own organization. */
export async function saveTutorialProgress(ctx: Ctx, tutorial: string, status: string, step: number): Promise<TutorialProgress> {
  if (!isTutorialId(tutorial)) throw new ValidationError("Unknown tutorial.");
  if (!STATUSES.includes(status as TutorialStatus)) throw new ValidationError("Unknown tutorial status.");
  const last = TUTORIALS[tutorial].steps.length - 1;
  if (!Number.isInteger(step) || step < 0) throw new ValidationError("Invalid tutorial step.");
  const at = Math.min(step, last);
  await db().run(
    `INSERT INTO tutorial_progress (org_id, user_id, tutorial, status, step, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, tutorial) DO UPDATE SET status = excluded.status, step = excluded.step, updated_at = excluded.updated_at`,
    [ctx.orgId, ctx.userId, tutorial, status, at, new Date().toISOString()],
  );
  return { status: status as TutorialStatus, step: at };
}
