-- Independent feed tables. Existing application records are never modified by migration.
CREATE TABLE praxis_opportunities (
 id TEXT PRIMARY KEY NOT NULL,
 canonical_url TEXT NOT NULL UNIQUE,
 company TEXT NOT NULL,
 role TEXT NOT NULL,
 seniority TEXT,
 work_mode TEXT,
 location TEXT,
 professional_area TEXT,
 employment_type TEXT,
 salary_min REAL,
 salary_max REAL,
 currency TEXT,
 salary_period TEXT,
 relevance INTEGER CHECK(relevance IS NULL OR relevance BETWEEN 0 AND 100),
 published_at TEXT,
 discovered_at TEXT NOT NULL,
 verified_at TEXT,
 availability TEXT NOT NULL DEFAULT 'unknown' CHECK(availability IN ('open','closed','unknown')),
 summary TEXT,
 alignment_reason TEXT,
 blockers TEXT,
 manual_state TEXT NOT NULL DEFAULT 'new' CHECK(manual_state IN ('new','evaluating','favorite','selected','submitted','discarded','closed','archived')),
 personal_notes TEXT,
 application_id TEXT REFERENCES applications(id),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE praxis_opportunity_sources (
 id TEXT PRIMARY KEY NOT NULL,
 opportunity_id TEXT NOT NULL REFERENCES praxis_opportunities(id),
 platform TEXT NOT NULL,
 external_id TEXT,
 original_url TEXT NOT NULL,
 canonical_url TEXT NOT NULL UNIQUE,
 created_at TEXT NOT NULL,
 UNIQUE(platform, external_id)
);
CREATE INDEX praxis_opportunity_source_parent ON praxis_opportunity_sources(opportunity_id);
CREATE INDEX praxis_opportunity_sort ON praxis_opportunities(relevance DESC, discovered_at DESC);
CREATE TABLE praxis_opportunity_events (
 id TEXT PRIMARY KEY NOT NULL,
 opportunity_id TEXT NOT NULL REFERENCES praxis_opportunities(id),
 event_type TEXT NOT NULL,
 actor TEXT NOT NULL CHECK(actor IN ('curator','owner')),
 details TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX praxis_opportunity_events_parent ON praxis_opportunity_events(opportunity_id,created_at);
CREATE TABLE praxis_feed_sync_runs (
 id TEXT PRIMARY KEY NOT NULL,
 request_hash TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('running','complete','partial','failed')),
 received INTEGER NOT NULL,
 created INTEGER NOT NULL,
 updated INTEGER NOT NULL,
 duplicates INTEGER NOT NULL,
 rejected INTEGER NOT NULL,
 errors_json TEXT NOT NULL,
 started_at TEXT NOT NULL,
 completed_at TEXT
);
