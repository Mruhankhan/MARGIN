import { db } from "./client";

/** A calendar date `days` from today (UTC), as YYYY-MM-DD, for use as a query parameter. */
export function dateOffset(days: number, from = new Date()): string {
  return new Date(from.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

/** A `%term%` pattern for LIKE/ILIKE with the user's wildcards escaped. */
export function likeTerm(q: string): string {
  return `%${q.trim().toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Next value of a per-organization counter, allocated atomically.
 * Concurrent callers always get distinct values; a unique constraint on the
 * reference column backs this up.
 */
export async function nextSequence(orgId: string, name: string, start: number): Promise<number> {
  const row = await db().get<{ value: number }>(
    `INSERT INTO org_sequences (org_id, name, value) VALUES (?, ?, ?)
     ON CONFLICT (org_id, name) DO UPDATE SET value = org_sequences.value + 1
     RETURNING value`,
    [orgId, name, start],
  );
  return row!.value;
}

export async function nextReference(orgId: string, prefix: string, start: number): Promise<string> {
  return `${prefix}-${await nextSequence(orgId, prefix, start)}`;
}
