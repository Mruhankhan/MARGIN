/**
 * Tutorial progress, per organization membership: which guided tours a person
 * has finished, skipped or left part-way, and the step to resume from.
 */
export const sql = /* sql */ `
CREATE TABLE tutorial_progress (
  org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tutorial text NOT NULL CHECK (length(tutorial) BETWEEN 1 AND 40),
  status text NOT NULL CHECK (status IN ('in_progress','completed','skipped')),
  step integer NOT NULL DEFAULT 0 CHECK (step >= 0),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, tutorial)
);
CREATE INDEX tutorial_progress_org ON tutorial_progress (org_id);
`;
