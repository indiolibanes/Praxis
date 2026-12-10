CREATE TABLE praxis_radar_profiles (
  account_id TEXT PRIMARY KEY REFERENCES praxis_accounts(id) ON DELETE CASCADE,
  settings TEXT NOT NULL CHECK (json_valid(settings)),
  email_enabled INTEGER NOT NULL DEFAULT 0 CHECK (email_enabled IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE praxis_radar_sources (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('pncp', 'partner', 'gupy', 'greenhouse', 'lever')),
  observed_at TEXT,
  state TEXT NOT NULL CHECK (state IN ('running', 'complete', 'partial', 'failed')),
  scan_day TEXT NOT NULL,
  checked_at TEXT NOT NULL
);

CREATE TABLE praxis_radar_postings (
  source_id TEXT NOT NULL REFERENCES praxis_radar_sources(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  identity TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  uf TEXT NOT NULL CHECK (uf IN ('MS', 'SP')),
  city TEXT,
  contract TEXT CHECK (contract IN ('clt', 'pj', 'gig')),
  description TEXT,
  published_at TEXT,
  ends_at TEXT,
  ends_on TEXT,
  compensation TEXT,
  eligibility TEXT,
  verified_at TEXT NOT NULL,
  unverified_at TEXT,
  checked_at TEXT NOT NULL,
  scan_day TEXT NOT NULL,
  PRIMARY KEY (source_id, external_id)
);
CREATE INDEX praxis_radar_postings_fresh ON praxis_radar_postings(uf, scan_day, checked_at);
CREATE INDEX praxis_radar_postings_identity ON praxis_radar_postings(identity, scan_day);
CREATE INDEX praxis_radar_postings_expiry ON praxis_radar_postings(ends_at) WHERE ends_at IS NOT NULL;

CREATE TABLE praxis_radar_deliveries (
  account_id TEXT NOT NULL REFERENCES praxis_radar_profiles(account_id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  revision INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'sent', 'abandoned')),
  payload TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT,
  PRIMARY KEY (account_id, day)
);

CREATE TABLE praxis_radar_notified (
  account_id TEXT NOT NULL REFERENCES praxis_radar_profiles(account_id) ON DELETE CASCADE,
  identity TEXT NOT NULL,
  notified_at TEXT NOT NULL,
  PRIMARY KEY (account_id, identity)
);
