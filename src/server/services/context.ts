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

interface SchemaIssue {
  code: string;
  path: PropertyKey[];
  message: string;
  input?: unknown;
  origin?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  inclusive?: boolean;
  expected?: string;
  format?: string;
}

/** Messages the schema library writes on its own; anything else was written for people and is kept. */
const LIBRARY_MESSAGE = /^(Invalid|Too (big|small)|Required|Expected|Unrecognized)/;

function fieldLabel(path: PropertyKey[]): string {
  const key = [...path].reverse().find((p): p is string => typeof p === "string");
  if (!key) return "This value";
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Rewrites one schema issue in plain language, naming the field. */
export function describeIssue(issue: SchemaIssue): string {
  if (!LIBRARY_MESSAGE.test(issue.message)) return issue.message;
  const label = fieldLabel(issue.path);
  const n = (v: number | bigint | undefined) => Number(v ?? 0).toLocaleString("en-US");
  switch (issue.code) {
    case "invalid_type":
      if (issue.input === undefined || issue.input === null || issue.input === "") return `${label} is required.`;
      if (issue.expected === "number") return `${label} must be a number.`;
      return `${label} isn't valid.`;
    case "too_small":
      if (issue.origin === "string") return Number(issue.minimum) <= 1 ? `${label} is required.` : `${label} must be at least ${n(issue.minimum)} characters.`;
      if (issue.origin === "array" || issue.origin === "set") return `${label}: choose at least ${n(issue.minimum)}.`;
      return issue.inclusive === false ? `${label} must be more than ${n(issue.minimum)}.` : `${label} must be at least ${n(issue.minimum)}.`;
    case "too_big":
      if (issue.origin === "string") return `${label} must be ${n(issue.maximum)} characters or fewer.`;
      if (issue.origin === "array" || issue.origin === "set") return `${label}: choose at most ${n(issue.maximum)}.`;
      return issue.inclusive === false ? `${label} must be less than ${n(issue.maximum)}.` : `${label} can't be more than ${n(issue.maximum)}.`;
    case "invalid_value":
      return `${label}: choose one of the listed options.`;
    case "invalid_format":
      if (issue.format === "email") return `${label} must be a valid email address.`;
      if (issue.format === "url") return `${label} must be a valid web address.`;
      return `${label} isn't in the right format.`;
    default:
      return `${label} isn't valid.`;
  }
}

/** A ValidationError for a failed schema check: every problem, each naming its field. */
export function invalidInput(error: { issues: SchemaIssue[] }): ValidationError {
  const fields: Record<string, string> = {};
  const messages: string[] = [];
  for (const issue of error.issues) {
    const text = describeIssue(issue);
    const key = issue.path.map(String).join(".") || "_";
    if (fields[key]) continue;
    fields[key] = text;
    if (!messages.includes(text)) messages.push(text);
  }
  return new ValidationError(messages.slice(0, 3).join(" "), fields);
}
