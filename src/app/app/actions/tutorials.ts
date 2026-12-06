"use server";

import { saveTutorialProgress } from "@/server/services/tutorials";
import { run, type ActionResult } from "./result";

/** Saves the member's place in a tutorial. Called by the tour as it moves; changes nothing else. */
export async function saveTutorialAction(tutorial: string, status: string, step: number): Promise<ActionResult> {
  return run(async (ctx) => {
    const saved = await saveTutorialProgress(ctx, String(tutorial), String(status), Number(step));
    return { data: saved };
  });
}
