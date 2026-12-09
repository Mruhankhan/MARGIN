/**
 * Integrity and performance, additive only.
 * - One live purchase order per awarded sourcing event, enforced by the database (created only when existing
 *   data already satisfies it, so this migration can never fail a deploy; the service layer enforces the
 *   same rule under a lock either way).
 * - Receipts looked up by order, sessions by membership.
 */
export const sql = /* sql */ `
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM purchase_orders WHERE event_id IS NOT NULL AND status <> 'cancelled'
    GROUP BY org_id, event_id HAVING COUNT(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS purchase_orders_one_per_event ON purchase_orders (org_id, event_id) WHERE event_id IS NOT NULL AND status <> 'cancelled';
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS deliveries_po ON deliveries (org_id, po_id);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
`;
