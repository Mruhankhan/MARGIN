/**
 * Purchase order lifecycle and request attachments. Additive only: new nullable columns,
 * defaults for existing rows, and a wider check on documents.entity_type.
 *
 * - Orders remember the sourcing event and quotation they came from, the supplier's
 *   acknowledgement, emailing to the supplier, and cancellation (whole or the open remainder).
 * - Receipts carry a discrepancy note.
 * - Purchase requests can hold documents (drawings, specifications).
 */
export const sql = /* sql */ `
ALTER TABLE purchase_orders
  ADD COLUMN event_id text REFERENCES sourcing_events(id) ON DELETE SET NULL,
  ADD COLUMN quotation_id text REFERENCES quotations(id) ON DELETE SET NULL,
  ADD COLUMN unit text NOT NULL DEFAULT 'units',
  ADD COLUMN delivery_location text,
  ADD COLUMN payment_terms text,
  ADD COLUMN acknowledged_at timestamptz,
  ADD COLUMN acknowledged_by text REFERENCES users(id),
  ADD COLUMN supplier_reference text,
  ADD COLUMN confirmed_date date,
  ADD COLUMN sent_at timestamptz,
  ADD COLUMN sent_to text,
  ADD COLUMN send_error text,
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by text REFERENCES users(id),
  ADD COLUMN cancel_reason text,
  ADD COLUMN original_total numeric(16,2);
CREATE INDEX purchase_orders_event ON purchase_orders (org_id, event_id) WHERE event_id IS NOT NULL;
CREATE INDEX purchase_orders_status ON purchase_orders (org_id, status);

ALTER TABLE deliveries ADD COLUMN note text NOT NULL DEFAULT '';

ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_entity_type_check;
ALTER TABLE documents ADD CONSTRAINT documents_entity_type_check CHECK (entity_type IN ('contract','supplier','purchase_request'));
`;
