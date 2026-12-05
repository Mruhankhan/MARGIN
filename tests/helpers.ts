import { createTestDb } from "@/server/db/client";
import { ctxForUser, type Ctx } from "@/server/services/context";

export function freshDb() {
  return createTestDb(true);
}
export function as(userId: "usr_dana" | "usr_sam" | "usr_priya" | "usr_alex" | "usr_jo"): Ctx {
  const c = ctxForUser(userId);
  if (!c) throw new Error(`missing user ${userId}`);
  return c;
}
