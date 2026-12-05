import { db } from "@/server/db/client";
import { permissionsFor, type Permission } from "@/server/auth/rbac";

/** Authenticated request context. Every service call is scoped by ctx.orgId. */
export interface Ctx {
  userId: string;
  orgId: string;
  orgName: string;
  isDemoOrg: boolean;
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

export function ctxForUser(userId: string): Ctx | null {
  const row = db().get<{ id: string; org_id: string; name: string; email: string; title: string | null; role: string; approval_limit: number; org_name: string; is_demo: number }>(
    `SELECT u.id, u.org_id, u.name, u.email, u.title, u.role, u.approval_limit, o.name AS org_name, o.is_demo
     FROM users u JOIN organizations o ON o.id = u.org_id WHERE u.id = ?`,
    [userId],
  );
  if (!row) return null;
  return {
    userId: row.id,
    orgId: row.org_id,
    orgName: row.org_name,
    isDemoOrg: Boolean(row.is_demo),
    name: row.name,
    email: row.email,
    title: row.title,
    role: row.role,
    permissions: permissionsFor(row.role),
    approvalLimit: row.approval_limit,
  };
}
