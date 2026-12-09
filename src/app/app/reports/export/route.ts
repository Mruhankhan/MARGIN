import { getCtx } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { dateOffset } from "@/server/db/sql";

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // Neutralize spreadsheet formula injection from supplier-provided text.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Purchase orders for the last 12 months as CSV, scoped to the signed-in organization. */
export async function GET() {
  const ctx = await getCtx();
  if (!ctx) return new Response("Sign in required", { status: 401 });
  const rows = await db().all<Record<string, unknown>>(
    `SELECT p.po_number, p.ordered_on, s.name AS supplier, p.item, p.category, p.department, p.quantity, p.unit_price, p.shipping, p.total, p.status
     FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id WHERE p.org_id = ? AND p.ordered_on >= ?::date ORDER BY p.ordered_on`,
    [ctx.orgId, dateOffset(-365)],
  );
  const cols = ["po_number", "ordered_on", "supplier", "item", "category", "department", "quantity", "unit_price", "shipping", "total", "status"];
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="margin-spend-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
