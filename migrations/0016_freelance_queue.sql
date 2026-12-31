-- Private, owner-reviewed freelance proposals. No platform credentials or CV bytes.
CREATE TABLE IF NOT EXISTS praxis_freelance_queue (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform = 'upwork'),
  external_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  brief TEXT NOT NULL,
  budget TEXT NOT NULL DEFAULT '',
  connects INTEGER CHECK (connects IS NULL OR connects >= 0),
  source TEXT NOT NULL CHECK (source IN ('manual','official_alert')),
  priority INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','prepared','approved','discarded','submitted')),
  review_day TEXT,
  proposal TEXT,
  resume_id TEXT,
  resume_name TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (account_id, platform, external_id)
);
CREATE INDEX IF NOT EXISTS praxis_freelance_review ON praxis_freelance_queue(account_id, review_day, state, priority, created_at);
