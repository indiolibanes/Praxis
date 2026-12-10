CREATE TABLE praxis_radar_postings_next (
  source_id TEXT NOT NULL REFERENCES praxis_radar_sources(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  identity TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  uf TEXT NOT NULL CHECK (uf IN ('AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO')),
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
INSERT INTO praxis_radar_postings_next (source_id, external_id, identity, url, title, company, uf, city, contract, description, published_at, ends_at, ends_on, compensation, eligibility, verified_at, unverified_at, checked_at, scan_day)
SELECT source_id, external_id, identity, url, title, company, uf, city, contract, description, published_at, ends_at, ends_on, compensation, eligibility, verified_at, unverified_at, checked_at, scan_day FROM praxis_radar_postings;

DROP TABLE praxis_radar_postings;
ALTER TABLE praxis_radar_postings_next RENAME TO praxis_radar_postings;

CREATE INDEX praxis_radar_postings_fresh ON praxis_radar_postings(uf, scan_day, checked_at);
CREATE INDEX praxis_radar_postings_identity ON praxis_radar_postings(identity, scan_day);
CREATE INDEX praxis_radar_postings_expiry ON praxis_radar_postings(ends_at) WHERE ends_at IS NOT NULL;
