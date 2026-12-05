/**
 * Meridian relational schema (SQLite dialect, portable to Postgres).
 *
 * Every business table carries `org_id` and every query in the service layer
 * filters by it: tenant isolation is enforced in code paths, not by convention.
 * Monetary amounts are stored as REAL dollars rounded to cents by the domain
 * layer (see domain/money.ts). JSON columns hold small, schema-validated blobs.
 */
export const SCHEMA_VERSION = 3;

export const SCHEMA_SQL = /* sql */ `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  industry TEXT NOT NULL DEFAULT 'manufacturing',
  is_demo INTEGER NOT NULL DEFAULT 0,
  emergency_stop INTEGER NOT NULL DEFAULT 0,
  emergency_stop_by TEXT,
  emergency_stop_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_key TEXT NOT NULL REFERENCES roles(key) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  PRIMARY KEY (role_key, permission)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  title TEXT,
  role TEXT NOT NULL REFERENCES roles(key),
  approval_limit REAL NOT NULL DEFAULT 0,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_org ON users(org_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS organization_policies (
  org_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  ai_authority_level INTEGER NOT NULL DEFAULT 2,
  max_unit_price REAL,
  max_total_purchase REAL NOT NULL,
  max_contract_value REAL NOT NULL,
  max_contract_months INTEGER NOT NULL,
  permitted_payment_terms TEXT NOT NULL,
  approved_suppliers_only INTEGER NOT NULL DEFAULT 0,
  required_certifications TEXT NOT NULL,
  prohibited_clauses TEXT NOT NULL,
  approval_threshold REAL NOT NULL,
  allowed_channels TEXT NOT NULL,
  delegated_max_rounds INTEGER NOT NULL DEFAULT 4,
  scoring_weights TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  website TEXT,
  city TEXT,
  country TEXT,
  region TEXT,
  industry TEXT,
  categories TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'prospect',
  risk TEXT NOT NULL DEFAULT 'unassessed',
  min_order_qty INTEGER,
  lead_time_days INTEGER,
  price_level REAL,
  payment_details_fingerprint TEXT,
  payment_details_changed_at TEXT,
  payment_hold INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_suppliers_org ON suppliers(org_id, status);

CREATE TABLE IF NOT EXISTS supplier_contacts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  role TEXT,
  verified INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_contacts_supplier ON supplier_contacts(org_id, supplier_id);

CREATE TABLE IF NOT EXISTS supplier_products (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  list_price REAL,
  unit TEXT NOT NULL DEFAULT 'unit',
  provenance TEXT NOT NULL DEFAULT 'supplier_provided'
);
CREATE INDEX IF NOT EXISTS idx_products_supplier ON supplier_products(org_id, supplier_id);

CREATE TABLE IF NOT EXISTS supplier_certifications (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  expires_on TEXT,
  provenance TEXT NOT NULL DEFAULT 'supplier_provided',
  source TEXT
);
CREATE INDEX IF NOT EXISTS idx_certs_supplier ON supplier_certifications(org_id, supplier_id);

-- Structured facts with provenance: verified, supplier_provided, third_party, ai_estimate.
CREATE TABLE IF NOT EXISTS supplier_facts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  factor TEXT NOT NULL,
  value REAL NOT NULL,
  provenance TEXT NOT NULL,
  source TEXT NOT NULL,
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_facts_supplier ON supplier_facts(org_id, supplier_id, factor);

CREATE TABLE IF NOT EXISTS supplier_evaluations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  total REAL,
  coverage REAL NOT NULL,
  breakdown TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS purchase_requests (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  reference TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  department TEXT NOT NULL,
  quantity REAL NOT NULL,
  unit TEXT NOT NULL,
  recurrence TEXT NOT NULL DEFAULT 'one_time',
  specifications TEXT NOT NULL DEFAULT '',
  needed_by TEXT,
  delivery_location TEXT,
  budget_total REAL,
  required_certifications TEXT NOT NULL DEFAULT '[]',
  max_lead_time_days INTEGER,
  status TEXT NOT NULL DEFAULT 'submitted',
  requester_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pr_org ON purchase_requests(org_id, status);

CREATE TABLE IF NOT EXISTS purchase_request_items (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  quantity REAL NOT NULL,
  unit TEXT NOT NULL,
  specification TEXT NOT NULL DEFAULT '',
  target_unit_price REAL
);

CREATE TABLE IF NOT EXISTS sourcing_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
  reference TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  rfq_text TEXT,
  response_due TEXT,
  awarded_supplier_id TEXT REFERENCES suppliers(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_org ON sourcing_events(org_id, status);

CREATE TABLE IF NOT EXISTS supplier_invitations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES sourcing_events(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'selected',
  channel TEXT NOT NULL DEFAULT 'email',
  sent_at TEXT,
  UNIQUE (event_id, supplier_id)
);

CREATE TABLE IF NOT EXISTS quotations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES sourcing_events(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  unit_price REAL,
  quantity REAL,
  shipping REAL,
  taxes_fees REAL,
  moq INTEGER,
  payment_terms TEXT,
  delivery_days INTEGER,
  warranty_months INTEGER,
  certifications TEXT NOT NULL DEFAULT '[]',
  conditions TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual',
  raw_text TEXT,
  flags TEXT NOT NULL DEFAULT '[]',
  received_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_quotes_event ON quotations(org_id, event_id);

CREATE TABLE IF NOT EXISTS quotation_items (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  quotation_id TEXT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity REAL,
  unit_price REAL
);

CREATE TABLE IF NOT EXISTS negotiations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  reference TEXT NOT NULL,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id),
  request_id TEXT REFERENCES purchase_requests(id),
  quotation_id TEXT REFERENCES quotations(id),
  objective TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'copilot',
  mode_authorized_by TEXT REFERENCES users(id),
  mode_authorized_at TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  baseline_price REAL,
  initial_offer REAL NOT NULL,
  target_price REAL NOT NULL,
  max_price REAL NOT NULL,
  quantity REAL NOT NULL,
  quantity_period TEXT NOT NULL DEFAULT 'month',
  required_payment_terms TEXT NOT NULL DEFAULT 'Net 30',
  max_contract_months INTEGER NOT NULL DEFAULT 12,
  strategy TEXT NOT NULL DEFAULT '',
  allowed_concessions TEXT NOT NULL DEFAULT '[]',
  max_rounds INTEGER NOT NULL DEFAULT 5,
  supplier_price REAL,
  our_last_offer REAL,
  supplier_terms TEXT NOT NULL DEFAULT '{}',
  escalation_reasons TEXT NOT NULL DEFAULT '[]',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_neg_org ON negotiations(org_id, status);

CREATE TABLE IF NOT EXISTS negotiation_rounds (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  negotiation_id TEXT NOT NULL REFERENCES negotiations(id) ON DELETE CASCADE,
  round_no INTEGER NOT NULL,
  party TEXT NOT NULL,
  price REAL,
  terms TEXT NOT NULL DEFAULT '{}',
  rationale TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '[]',
  policy_check TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rounds_neg ON negotiation_rounds(org_id, negotiation_id);

CREATE TABLE IF NOT EXISTS negotiation_messages (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  negotiation_id TEXT NOT NULL REFERENCES negotiations(id) ON DELETE CASCADE,
  round_id TEXT REFERENCES negotiation_rounds(id),
  direction TEXT NOT NULL,
  status TEXT NOT NULL,
  subject TEXT,
  body TEXT NOT NULL,
  author TEXT NOT NULL,
  sender_verified INTEGER,
  is_simulated INTEGER NOT NULL DEFAULT 0,
  security_flags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_msgs_neg ON negotiation_messages(org_id, negotiation_id);

CREATE TABLE IF NOT EXISTS contracts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id TEXT REFERENCES suppliers(id),
  negotiation_id TEXT REFERENCES negotiations(id),
  reference TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_review',
  start_date TEXT,
  end_date TEXT,
  value REAL,
  auto_renewal INTEGER,
  renewal_notice_days INTEGER,
  payment_terms TEXT,
  parties TEXT NOT NULL DEFAULT '[]',
  file_name TEXT,
  body TEXT NOT NULL DEFAULT '',
  security_flags TEXT NOT NULL DEFAULT '[]',
  execution_status TEXT NOT NULL DEFAULT 'not_executed',
  uploaded_by TEXT REFERENCES users(id),
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contracts_org ON contracts(org_id, end_date);

CREATE TABLE IF NOT EXISTS contract_clauses (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  section_ref TEXT NOT NULL,
  clause_type TEXT NOT NULL,
  original_text TEXT NOT NULL,
  plain_language TEXT NOT NULL,
  concern TEXT,
  severity TEXT NOT NULL DEFAULT 'info',
  suggested_revision TEXT,
  policy_violation TEXT,
  review_status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_clauses_contract ON contract_clauses(org_id, contract_id);

CREATE TABLE IF NOT EXISTS contract_milestones (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'upcoming'
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id),
  request_id TEXT REFERENCES purchase_requests(id),
  po_number TEXT NOT NULL,
  item TEXT NOT NULL,
  category TEXT NOT NULL,
  department TEXT NOT NULL,
  quantity REAL NOT NULL,
  unit_price REAL NOT NULL,
  shipping REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued',
  ordered_on TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_po_org ON purchase_orders(org_id, supplier_id, ordered_on);

CREATE TABLE IF NOT EXISTS deliveries (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id),
  promised_date TEXT NOT NULL,
  delivered_date TEXT,
  quantity REAL NOT NULL,
  defects REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_deliveries_supplier ON deliveries(org_id, supplier_id);

CREATE TABLE IF NOT EXISTS supplier_performance_records (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  on_time_rate REAL NOT NULL,
  defect_rate REAL NOT NULL,
  responsiveness_hours REAL,
  price_index REAL,
  orders INTEGER NOT NULL DEFAULT 0,
  UNIQUE (supplier_id, period)
);

CREATE TABLE IF NOT EXISTS relationship_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  entity_type TEXT,
  entity_id TEXT,
  actor TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rel_supplier ON relationship_events(org_id, supplier_id, occurred_at);

CREATE TABLE IF NOT EXISTS opportunities (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  detection_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  supplier_id TEXT REFERENCES suppliers(id),
  evidence TEXT NOT NULL,
  baseline TEXT NOT NULL,
  alternative TEXT NOT NULL,
  estimated_annual_savings REAL NOT NULL,
  methodology TEXT NOT NULL,
  confidence TEXT NOT NULL,
  risks TEXT NOT NULL,
  recommended_action TEXT NOT NULL,
  approval_required TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  realized_savings REAL,
  realized_verified_by TEXT REFERENCES users(id),
  detected_at TEXT NOT NULL,
  UNIQUE (org_id, detection_key)
);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  amount REAL,
  required_permission TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by TEXT REFERENCES users(id),
  decided_at TEXT,
  decision_note TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_approvals_org ON approvals(org_id, status);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  command TEXT NOT NULL,
  intent TEXT NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL,
  result_link TEXT,
  started_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_runs_org ON agent_runs(org_id, created_at);

CREATE TABLE IF NOT EXISTS agent_tasks (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  agent TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  output TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  authorization TEXT NOT NULL,
  result TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_org ON audit_events(org_id, created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  severity TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_org ON notifications(org_id, read_at);

CREATE TABLE IF NOT EXISTS integrations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_configured',
  settings TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  UNIQUE (org_id, provider)
);

CREATE TABLE IF NOT EXISTS demo_requests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  email TEXT NOT NULL,
  company_size TEXT,
  message TEXT,
  created_at TEXT NOT NULL
);
`;
