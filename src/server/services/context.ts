import { db } from "@/server/db/client";
import { permissionsFor, type Permission } from "@/server/auth/rbac";

/** Authenticated request context. Every service call is scoped by ctx.orgId. */
export interface Ctx {
  userId: string;
  orgId: string;
  orgName: string;
  /** The signed-in Google identity, when the context comes from a session. */
  accountId: string | null;
  name: string;
  email: string;
  title: string | null;
  role: string;
  permissions: Permission[];
  approvalLimit: number;
}

export class ForbiddenError extends Error {
  status = 403;
  constructor(message = "You don't have permission to do that.") {
    super(message);
  }
}
export class NotFoundError extends Error {
  status = 404;
  constructor(what = "Record") {
    super(`${what} not found.`);
  }
}
export class ValidationError extends Error {
  status = 400;
  constructor(message: string, public fields?: Record<string, string>) {
    super(message);
  }
}

export function can(ctx: Ctx, permission: Permission): boolean {
  return ctx.permissions.includes(permission);
}

export function assertCan(ctx: Ctx, permission: Permission): void {
  if (!can(ctx, permission)) throw new ForbiddenError(`Your role (${ctx.role.replace(/_/g, " ")}) does not include "${permission}".`);
}

/**
 * Builds the context for an organization membership. Returns null unless the
 * membership is active and its login identity (if any) is not disabled, so a
 * suspended or removed member loses access on their next request.
 */
export async function ctxForUser(userId: string): Promise<Ctx | null> {
  const row = await db().get<{ id: string; org_id: string; account_id: string | null; name: string; email: string; title: string | null; role: string; approval_limit: number; org_name: string }>(
    `SELECT u.id, u.org_id, u.account_id, u.name, u.email, u.title, u.role, u.approval_limit, o.name AS org_name
     FROM users u JOIN organizations o ON o.id = u.org_id LEFT JOIN accounts a ON a.id = u.account_id
     WHERE u.id = ? AND u.status = 'active' AND (u.account_id IS NULL OR a.disabled_at IS NULL)`,
    [userId],
  );
  if (!row) return null;
  return {
    userId: row.id,
    orgId: row.org_id,
    orgName: row.org_name,
    accountId: row.account_id,
    name: row.name,
    email: row.email,
    title: row.title,
    role: row.role,
    permissions: permissionsFor(row.role),
    approvalLimit: row.approval_limit,
  };
}
