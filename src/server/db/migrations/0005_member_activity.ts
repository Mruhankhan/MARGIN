/**
 * Read state for organization-wide notifications is kept per person (marking one read no longer marks it
 * read for everyone). Personal notifications keep using notifications.read_at.
 *
 * When each membership was last active, kept on the membership itself so it survives sign-out
 * (sessions are deleted when they end). Additive; backfilled from any sessions still on record.
 */
export const sql = /* sql */ `
CREATE TABLE IF NOT EXISTS notification_reads (
  notification_id text NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL,
  PRIMARY KEY (notification_id, user_id)
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at timestamptz;
UPDATE users u SET last_active_at = s.seen
FROM (SELECT user_id, MAX(last_seen_at) AS seen FROM sessions WHERE user_id IS NOT NULL GROUP BY user_id) s
WHERE s.user_id = u.id AND (u.last_active_at IS NULL OR u.last_active_at < s.seen);
`;
