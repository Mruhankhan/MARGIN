/**
 * Initial PostgreSQL schema.
 *
 * Conventions
 * - Every business table carries org_id; every service query filters by it.
 * - Timestamps are timestamptz; calendar dates are date. The driver returns both as ISO strings.
 * - Money is numeric. The driver returns numeric as a JS number; the domain layer rounds to cents.
 * - Flags are integer 0/1 for compatibility with the service layer.
 * - JSON blobs are text holding schema-validated JSON written by the services.
 */
export const sql = /* sql */ `
CREATE TABLE organizations (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 120),
  industry text NOT NULL DEFAULT 'other',
  company_size text,
  country text,
  website text,
  onboarding_completed_at timestamptz,
  emergency_stop integer NOT NULL DEFAULT 0,
  emergency_stop_by text,
  emergency_stop_at timestamptz,
  created_by_account text,
  created_at timestamptz NOT NULL
);

-- A login identity. Google is the only identity provider; we store its stable subject id, never a password.
CREATE TABLE accounts (
  id text PRIMARY KEY,
  google_sub text NOT NULL UNIQUE,
  email text NOT NULL,
  email_verified integer NOT NULL DEFAULT 0,
  name text NOT NULL,
  picture_url text,
  disabled_at timestamptz,
  created_at timestamptz NOT NULL,
  last_login_at timestamptz
);
CREATE UNIQUE INDEX accounts_email_lower ON accounts (lower(email));

-- An organization membership. Services call this a "user": ctx.userId is a membership id.
CREATE TABLE users (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  account_id text REFERENCES accounts(id) ON DELETE SET NULL,
  email text NOT NULL,
  name text NOT NULL,
  title text,
  role text NOT NULL CHECK (role IN ('admin','procurement_manager','buyer','finance_approver','viewer')),
  approval_limit numeric(16,2) NOT NULL DEFAULT 0 CHECK (approval_limit >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','removed')),
  invited_by text,
  status_changed_at timestamptz,
  created_at timestamptz NOT NULL
);
CREATE INDEX users_org ON users (org_id, status);
CREATE UNIQUE INDEX users_org_account ON users (org_id, account_id) WHERE account_id IS NOT NULL;
CREATE UNIQUE INDEX users_org_email ON users (org_id, lower(email));

CREATE TABLE invitations (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','procurement_manager','buyer','finance_approver','viewer')),
  approval_limit numeric(16,2) NOT NULL DEFAULT 0 CHECK (approval_limit >= 0),
  title text,
  token_hash text NOT NULL UNIQUE,
  invited_by text NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by_account text REFERENCES accounts(id),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL
);
CREATE INDEX invitations_org ON invitations (org_id, created_at);
CREATE INDEX invitations_email ON invitations (lower(email)) WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- Sessions store only a SHA-256 hash of the cookie token.
CREATE TABLE sessions (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id text REFERENCES users(id) ON DELETE SET NULL,
  org_id text REFERENCES organizations(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL
);
CREATE INDEX sessions_account ON sessions (account_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE rate_limits (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  count integer NOT NULL
);

-- Per-organization counters for human-readable references (PR-1001, PO-5001, C-201...).
CREATE TABLE org_sequences (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  value integer NOT NULL,
  PRIMARY KEY (org_id, name)
);

CREATE TABLE organization_policies (
  org_id text PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  ai_authority_level integer NOT NULL DEFAULT 2 CHECK (ai_authority_level BETWEEN 1 AND 3),
  max_unit_price numeric(18,4),
  max_total_purchase numeric(16,2) NOT NULL,
  max_contract_value numeric(16,2) NOT NULL,
  max_contract_months integer NOT NULL,
  permitted_payment_terms text NOT NULL,
  approved_suppliers_only integer NOT NULL DEFAULT 0,
  required_certifications text NOT NULL,
  prohibited_clauses text NOT NULL,
  approval_threshold numeric(16,2) NOT NULL,
  allowed_channels text NOT NULL,
  delegated_max_rounds integer NOT NULL DEFAULT 4,
  scoring_weights text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL,
  updated_by text
);

CREATE TABLE suppliers (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  website text,
  city text,
  country text,
  region text,
  industry text,
  categories text NOT NULL DEFAULT '[]',
  status text NOT NULL DEFAULT 'prospect',
  risk text NOT NULL DEFAULT 'unassessed',
  min_order_qty integer,
  lead_time_days integer,
  price_level numeric(6,3),
  payment_details_fingerprint text,
  payment_details_changed_at timestamptz,
  payment_hold integer NOT NULL DEFAULT 0,
  source text NOT NULL DEFAULT 'manual',
  external_ref text,
  archived_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz
);
CREATE INDEX suppliers_org ON suppliers (org_id, status);
CREATE UNIQUE INDEX suppliers_org_name ON suppliers (org_id, lower(name)) WHERE archived_at IS NULL;

CREATE TABLE supplier_contacts (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id text NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text,
  phone text,
  role text,
  verified integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supplier_contacts_supplier ON supplier_contacts (org_id, supplier_id);
CREATE INDEX supplier_contacts_email ON supplier_contacts (org_id, lower(email));

CREATE TABLE supplier_products (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id text NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text NOT NULL,
  list_price numeric(18,4),
  unit text NOT NULL DEFAULT 'unit',
  provenance text NOT NULL DEFAULT 'supplier_provided'
);
CREATE INDEX supplier_products_supplier ON supplier_products (org_id, supplier_id);

CREATE TABLE supplier_certifications (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id text NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  name text NOT NULL,
  expires_on date,
  provenance text NOT NULL DEFAULT 'supplier_provided',
  source text
);
CREATE INDEX supplier_certifications_supplier ON supplier_certifications (org_id, supplier_id);

-- Structured facts with provenance: verified, supplier_provided, third_party, ai_estimate.
CREATE TABLE supplier_facts (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id text NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  factor text NOT NULL,
  value double precision NOT NULL,
  provenance text NOT NULL,
  source text NOT NULL,
  recorded_at timestamptz NOT NULL
);
CREATE INDEX supplier_facts_supplier ON supplier_facts (org_id, supplier_id, factor);

CREATE TABLE purchase_requests (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  reference text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL,
  department text NOT NULL,
  quantity numeric(16,3) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL,
  recurrence text NOT NULL DEFAULT 'one_time',
  specifications text NOT NULL DEFAULT '',
  needed_by date,
  delivery_location text,
  estimated_unit_price numeric(18,4),
  budget_total numeric(16,2),
  required_certifications text NOT NULL DEFAULT '[]',
  max_lead_time_days integer,
  status text NOT NULL DEFAULT 'pending_approval',
  approval_id text,
  requester_id text REFERENCES users(id),
  created_at timestamptz NOT NULL,
  updated_at timestamptz,
  UNIQUE (org_id, reference)
);
CREATE INDEX purchase_requests_org ON purchase_requests (org_id, status);

CREATE TABLE purchase_request_items (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  request_id text NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
  name text NOT NULL,
  quantity numeric(16,3) NOT NULL,
  unit text NOT NULL,
  specification text NOT NULL DEFAULT '',
  target_unit_price numeric(18,4)
);
CREATE INDEX purchase_request_items_request ON purchase_request_items (org_id, request_id);

CREATE TABLE sourcing_events (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  request_id text NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
  reference text NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  rfq_text text,
  response_due date,
  awarded_supplier_id text REFERENCES suppliers(id),
  created_at timestamptz NOT NULL,
  UNIQUE (org_id, reference)
);
CREATE INDEX sourcing_events_org ON sourcing_events (org_id, status);

CREATE TABLE mail_connections (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('gmail','outlook')),
  email_address text NOT NULL,
  access_token_enc text,
  refresh_token_enc text,
  token_expires_at timestamptz,
  scopes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','error','disconnected')),
  is_default integer NOT NULL DEFAULT 0,
  sync_cursor text,
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX mail_connections_unique ON mail_connections (org_id, provider, lower(email_address));
CREATE UNIQUE INDEX mail_connections_default ON mail_connections (org_id) WHERE is_default = 1 AND status <> 'disconnected';

CREATE TABLE supplier_invitations (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  event_id text NOT NULL REFERENCES sourcing_events(id) ON DELETE CASCADE,
  supplier_id text NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'selected',
  channel text NOT NULL DEFAULT 'email',
  to_address text,
  connection_id text REFERENCES mail_connections(id) ON DELETE SET NULL,
  delivery_status text NOT NULL DEFAULT 'not_sent',
  provider_message_id text,
  provider_thread_id text,
  delivery_error text,
  sent_at timestamptz,
  UNIQUE (event_id, supplier_id)
);
CREATE INDEX supplier_invitations_org ON supplier_invitations (org_id, event_id);

CREATE TABLE quotations (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  event_id text NOT NULL REFERENCES sourcing_events(id) ON DELETE CASCADE,
  supplier_id text NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  unit_price numeric(18,4),
  quantity numeric(16,3),
  shipping numeric(16,2),
  taxes_fees numeric(16,2),
  moq integer,
  payment_terms text,
  delivery_days integer,
  warranty_months integer,
  certifications text NOT NULL DEFAULT '[]',
  conditions text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'manual',
  raw_text text,
  flags text NOT NULL DEFAULT '[]',
  received_at timestamptz NOT NULL
);
CREATE INDEX quotations_event ON quotations (org_id, event_id);

CREATE TABLE negotiations (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  reference text NOT NULL,
  supplier_id text NOT NULL REFERENCES suppliers(id),
  request_id text REFERENCES purchase_requests(id),
  quotation_id text REFERENCES quotations(id),
  objective text NOT NULL,
  mode text NOT NULL DEFAULT 'copilot',
  mode_authorized_by text REFERENCES users(id),
  mode_authorized_at timestamptz,
  status text NOT NULL DEFAULT 'draft',
  baseline_price numeric(18,4),
  initial_offer numeric(18,4) NOT NULL,
  target_price numeric(18,4) NOT NULL,
  max_price numeric(18,4) NOT NULL,
  quantity numeric(16,3) NOT NULL,
  quantity_period text NOT NULL DEFAULT 'month',
  required_payment_terms text NOT NULL DEFAULT 'Net 30',
  max_contract_months integer NOT NULL DEFAULT 12,
  strategy text NOT NULL DEFAULT '',
  allowed_concessions text NOT NULL DEFAULT '[]',
  max_rounds integer NOT NULL DEFAULT 5,
  supplier_price numeric(18,4),
  our_last_offer numeric(18,4),
  supplier_terms text NOT NULL DEFAULT '{}',
  escalation_reasons text NOT NULL DEFAULT '[]',
  thread_connection_id text REFERENCES mail_connections(id) ON DELETE SET NULL,
  thread_id text,
  created_by text REFERENCES users(id),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (org_id, reference),
  CHECK (target_price <= max_price)
);
CREATE INDEX negotiations_org ON negotiations (org_id, status);

CREATE TABLE negotiation_rounds (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  negotiation_id text NOT NULL REFERENCES negotiations(id) ON DELETE CASCADE,
  round_no integer NOT NULL,
  party text NOT NULL,
  price numeric(18,4),
  terms text NOT NULL DEFAULT '{}',
  rationale text NOT NULL DEFAULT '',
  evidence text NOT NULL DEFAULT '[]',
  policy_check text NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL,
  UNIQUE (negotiation_id, round_no)
);
CREATE INDEX negotiation_rounds_neg ON negotiation_rounds (org_id, negotiation_id);

-- Messages in a negotiation thread. delivery_status records what actually happened at the provider.
CREATE TABLE negotiation_messages (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  negotiation_id text NOT NULL REFERENCES negotiations(id) ON DELETE CASCADE,
  round_id text REFERENCES negotiation_rounds(id),
  direction text NOT NULL CHECK (direction IN ('inbound','outbound','internal')),
  status text NOT NULL,
  subject text,
  body text NOT NULL,
  author text NOT NULL,
  sender_verified integer,
  security_flags text NOT NULL DEFAULT '[]',
  to_address text,
  from_address text,
  connection_id text REFERENCES mail_connections(id) ON DELETE SET NULL,
  delivery_status text NOT NULL DEFAULT 'not_sent',
  provider_message_id text,
  provider_thread_id text,
  delivery_error text,
  inbound_email_id text,
  created_at timestamptz NOT NULL,
  sent_at timestamptz
);
CREATE INDEX negotiation_messages_neg ON negotiation_messages (org_id, negotiation_id);

-- Supplier email pulled from a connected mailbox. Untrusted: scanned, shown, never obeyed.
CREATE TABLE inbound_emails (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  connection_id text NOT NULL REFERENCES mail_connections(id) ON DELETE CASCADE,
  provider_message_id text NOT NULL,
  provider_thread_id text,
  from_address text NOT NULL,
  subject text NOT NULL DEFAULT '',
  body text NOT NULL,
  received_at timestamptz NOT NULL,
  entity_type text,
  entity_id text,
  supplier_id text REFERENCES suppliers(id) ON DELETE SET NULL,
  sender_verified integer,
  security_flags text NOT NULL DEFAULT '[]',
  extracted text NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','recorded','dismissed')),
  handled_by text REFERENCES users(id),
  created_at timestamptz NOT NULL,
  UNIQUE (connection_id, provider_message_id)
);
CREATE INDEX inbound_emails_entity ON inbound_emails (org_id, entity_type, entity_id);

CREATE TABLE documents (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_type text NOT NULL CHECK (entity_type IN ('contract','supplier')),
  entity_id text NOT NULL,
  file_name text NOT NULL,
  content_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  sha256 text NOT NULL,
  data bytea NOT NULL,
  uploaded_by text REFERENCES users(id),
  created_at timestamptz NOT NULL
);
CREATE INDEX documents_entity ON documents (org_id, entity_type, entity_id);

CREATE TABLE contracts (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id text REFERENCES suppliers(id),
  negotiation_id text REFERENCES negotiations(id),
  reference text NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'in_review',
  start_date date,
  end_date date,
  value numeric(16,2),
  auto_renewal integer,
  renewal_notice_days integer,
  payment_terms text,
  parties text NOT NULL DEFAULT '[]',
  file_name text,
  document_id text REFERENCES documents(id) ON DELETE SET NULL,
  body text NOT NULL DEFAULT '',
  security_flags text NOT NULL DEFAULT '[]',
  execution_status text NOT NULL DEFAULT 'not_executed',
  uploaded_by text REFERENCES users(id),
  created_at timestamptz NOT NULL,
  updated_at timestamptz,
  UNIQUE (org_id, reference)
);
CREATE INDEX contracts_org ON contracts (org_id, end_date);

CREATE TABLE contract_clauses (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  contract_id text NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  position integer NOT NULL,
  section_ref text NOT NULL,
  clause_type text NOT NULL,
  original_text text NOT NULL,
  plain_language text NOT NULL,
  concern text,
  severity text NOT NULL DEFAULT 'info',
  suggested_revision text,
  policy_violation text,
  review_status text NOT NULL DEFAULT 'pending',
  reviewed_by text REFERENCES users(id),
  reviewed_at timestamptz
);
CREATE INDEX contract_clauses_contract ON contract_clauses (org_id, contract_id);

CREATE TABLE contract_milestones (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  contract_id text NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  title text NOT NULL,
  kind text NOT NULL,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'upcoming'
);
CREATE INDEX contract_milestones_contract ON contract_milestones (org_id, contract_id);

CREATE TABLE purchase_orders (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id text NOT NULL REFERENCES suppliers(id),
  request_id text REFERENCES purchase_requests(id),
  approval_id text,
  po_number text NOT NULL,
  item text NOT NULL,
  category text NOT NULL,
  department text NOT NULL,
  quantity numeric(16,3) NOT NULL CHECK (quantity > 0),
  unit_price numeric(18,4) NOT NULL CHECK (unit_price >= 0),
  shipping numeric(16,2) NOT NULL DEFAULT 0,
  total numeric(16,2) NOT NULL,
  status text NOT NULL DEFAULT 'issued',
  promised_date date,
  ordered_on date NOT NULL,
  created_by text REFERENCES users(id),
  UNIQUE (org_id, po_number)
);
CREATE UNIQUE INDEX purchase_orders_approval ON purchase_orders (approval_id) WHERE approval_id IS NOT NULL;
CREATE INDEX purchase_orders_org ON purchase_orders (org_id, supplier_id, ordered_on);

CREATE TABLE deliveries (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  po_id text NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  supplier_id text NOT NULL REFERENCES suppliers(id),
  promised_date date NOT NULL,
  delivered_date date,
  quantity numeric(16,3) NOT NULL CHECK (quantity > 0),
  defects numeric(16,3) NOT NULL DEFAULT 0 CHECK (defects >= 0),
  recorded_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deliveries_supplier ON deliveries (org_id, supplier_id);

-- Supplier performance by month, computed from recorded deliveries. Nothing is stored or estimated.
CREATE VIEW supplier_performance_records AS
SELECT
  org_id,
  supplier_id,
  to_char(promised_date, 'YYYY-MM') AS period,
  avg(CASE WHEN delivered_date IS NOT NULL AND delivered_date <= promised_date THEN 1.0 ELSE 0.0 END)::double precision AS on_time_rate,
  (sum(defects) / NULLIF(sum(quantity), 0))::double precision AS defect_rate,
  NULL::double precision AS responsiveness_hours,
  NULL::double precision AS price_index,
  count(DISTINCT po_id)::integer AS orders
FROM deliveries
WHERE delivered_date IS NOT NULL OR promised_date < current_date
GROUP BY org_id, supplier_id, to_char(promised_date, 'YYYY-MM');

CREATE TABLE relationship_events (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id text NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  detail text NOT NULL DEFAULT '',
  entity_type text,
  entity_id text,
  actor text NOT NULL,
  occurred_at timestamptz NOT NULL
);
CREATE INDEX relationship_events_supplier ON relationship_events (org_id, supplier_id, occurred_at);

CREATE TABLE opportunities (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  detection_key text NOT NULL,
  kind text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  supplier_id text REFERENCES suppliers(id) ON DELETE SET NULL,
  evidence text NOT NULL,
  baseline text NOT NULL,
  alternative text NOT NULL,
  estimated_annual_savings numeric(16,2) NOT NULL,
  methodology text NOT NULL,
  confidence text NOT NULL,
  risks text NOT NULL,
  recommended_action text NOT NULL,
  approval_required text NOT NULL,
  status text NOT NULL DEFAULT 'new',
  realized_savings numeric(16,2),
  realized_verified_by text REFERENCES users(id),
  detected_at timestamptz NOT NULL,
  UNIQUE (org_id, detection_key)
);

CREATE TABLE approvals (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  title text NOT NULL,
  summary text NOT NULL,
  amount numeric(16,2),
  required_permission text NOT NULL,
  -- A membership id, or an agent name for agent-initiated requests.
  requested_by text NOT NULL,
  -- The person whose action led to this approval; they may never decide it.
  requester_user_id text REFERENCES users(id),
  status text NOT NULL DEFAULT 'pending',
  decided_by text REFERENCES users(id),
  decided_at timestamptz,
  decision_note text,
  payload text NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL
);
CREATE INDEX approvals_org ON approvals (org_id, status);

CREATE TABLE agent_runs (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  command text NOT NULL,
  intent text NOT NULL,
  status text NOT NULL,
  summary text NOT NULL DEFAULT '',
  provider text NOT NULL,
  result_link text,
  started_by text REFERENCES users(id),
  created_at timestamptz NOT NULL,
  finished_at timestamptz
);
CREATE INDEX agent_runs_org ON agent_runs (org_id, created_at);

CREATE TABLE agent_tasks (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  run_id text NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
  position integer NOT NULL,
  agent text NOT NULL,
  title text NOT NULL,
  status text NOT NULL,
  output text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL
);
CREATE INDEX agent_tasks_run ON agent_tasks (org_id, run_id);

CREATE TABLE audit_events (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_type text NOT NULL,
  actor_id text NOT NULL,
  actor_label text NOT NULL,
  action text NOT NULL,
  entity_type text,
  entity_id text,
  authorization_basis text NOT NULL,
  result text NOT NULL,
  detail text NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL
);
CREATE INDEX audit_events_org ON audit_events (org_id, created_at);
CREATE INDEX audit_events_actor ON audit_events (org_id, actor_id, created_at);
CREATE INDEX audit_events_entity ON audit_events (org_id, entity_id);

CREATE TABLE notifications (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id text REFERENCES users(id) ON DELETE CASCADE,
  severity text NOT NULL DEFAULT 'info',
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL
);
CREATE INDEX notifications_user ON notifications (org_id, user_id, read_at);
`;
