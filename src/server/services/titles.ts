import "server-only";
import { getCtx } from "@/server/auth/session";
import { db } from "@/server/db/client";

const QUERIES = {
  request: "SELECT reference || ' ' || title AS t FROM purchase_requests WHERE org_id = ? AND id = ?",
  supplier: "SELECT name AS t FROM suppliers WHERE org_id = ? AND id = ?",
  contract: "SELECT reference || ' ' || title AS t FROM contracts WHERE org_id = ? AND id = ?",
  negotiation: "SELECT n.reference || ' ' || s.name AS t FROM negotiations n JOIN suppliers s ON s.id = n.supplier_id WHERE n.org_id = ? AND n.id = ?",
  event: "SELECT reference || ' ' || title AS t FROM sourcing_events WHERE org_id = ? AND id = ?",
  order: "SELECT po_number || ' ' || item AS t FROM purchase_orders WHERE org_id = ? AND id = ?",
} as const;

/** A browser-tab title for a record page: its reference and name, scoped to the signed-in organization. */
export async function recordTitle(kind: keyof typeof QUERIES, id: string, fallback: string): Promise<string> {
  const ctx = await getCtx();
  if (!ctx || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return fallback;
  const row = await db().get<{ t: string }>(QUERIES[kind], [ctx.orgId, id]);
  return row?.t ? row.t.slice(0, 90) : "Not found";
}
