-- Accounts: every record belongs to exactly one account, and every query filters by it.
-- Existing records move to the bootstrap owner account. Its email stays empty in the
-- repository and is claimed at runtime by the configured owner on first sign-in.
PRAGMA defer_foreign_keys = true;
-- Rebuilt tables are refilled after the swap, so child rows find their parents
-- again before the transaction ends and no foreign key is left violated.

CREATE TABLE praxis_accounts (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 4 AND 128),
  email TEXT UNIQUE CHECK(email IS NULL OR (email = lower(trim(email)) AND instr(email, '@') > 1 AND length(email) <= 320)),
  role TEXT NOT NULL CHECK(role IN ('owner', 'member')),
  status TEXT NOT NULL CHECK(status IN ('unclaimed', 'invited', 'active', 'disabled')),
  display_name TEXT CHECK(display_name IS NULL OR length(display_name) <= 120),
  invited_by TEXT REFERENCES praxis_accounts(id),
  created_at TEXT NOT NULL,
  activated_at TEXT,
  updated_at TEXT NOT NULL,
  CHECK((status = 'unclaimed') = (email IS NULL))
);
CREATE UNIQUE INDEX praxis_accounts_single_owner ON praxis_accounts(role) WHERE role = 'owner';
INSERT INTO praxis_accounts(id, email, role, status, created_at, updated_at)
  VALUES ('acct_owner', NULL, 'owner', 'unclaimed', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- The merge trigger names applications; recreate it after the rebuild.
DROP TRIGGER IF EXISTS praxis_merge_applications;

-- Applications: reference numbers and job identities become unique per account.
DROP INDEX applications_canonical_url_unique;
DROP INDEX applications_external_unique;
DROP INDEX applications_company;
DROP INDEX applications_merged_into;
DROP INDEX applications_status_date;
CREATE TABLE applications_v4_stash AS SELECT * FROM applications;
CREATE TABLE applications_v5 (
 id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
 reference_number INTEGER NOT NULL CHECK(reference_number > 0),
 company_id TEXT NOT NULL REFERENCES companies(id), platform_id TEXT REFERENCES platforms(id),
 role TEXT NOT NULL CHECK(length(trim(role)) > 0), job_url TEXT, canonical_url TEXT, external_job_id TEXT,
 job_description TEXT, job_snapshot_at TEXT, discovered_at TEXT, submitted_at TEXT,
 status TEXT NOT NULL CHECK(status IN ('discovered','evaluating','preparing','submitted','screening','interview','technical_assessment','offer','rejected','withdrawn','hired','closed_without_response','archived')),
 seniority TEXT, employment_type TEXT, work_mode TEXT, location TEXT,
 advertised_salary_min REAL CHECK(advertised_salary_min IS NULL OR advertised_salary_min >= 0),
 advertised_salary_max REAL CHECK(advertised_salary_max IS NULL OR advertised_salary_max >= 0),
 requested_salary REAL CHECK(requested_salary IS NULL OR requested_salary >= 0), currency TEXT, salary_period TEXT,
 profile_alignment TEXT, alignment_notes TEXT, priority TEXT, notes TEXT, source TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, archived_at TEXT, revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
 merged_into_id TEXT REFERENCES applications(id), professional_intro TEXT, cover_letter TEXT,
 selected_skills_json TEXT CHECK(selected_skills_json IS NULL OR json_valid(selected_skills_json)),
 submission_evidence_json TEXT CHECK(submission_evidence_json IS NULL OR json_valid(submission_evidence_json)),
 CHECK(advertised_salary_min IS NULL OR advertised_salary_max IS NULL OR advertised_salary_min <= advertised_salary_max),
 UNIQUE(account_id, reference_number)
);
DROP TABLE applications;
ALTER TABLE applications_v5 RENAME TO applications;
INSERT INTO applications(id, account_id, reference_number, company_id, platform_id, role, job_url, canonical_url, external_job_id,
  job_description, job_snapshot_at, discovered_at, submitted_at, status, seniority, employment_type, work_mode, location,
  advertised_salary_min, advertised_salary_max, requested_salary, currency, salary_period, profile_alignment, alignment_notes,
  priority, notes, source, created_at, updated_at, archived_at, revision, merged_into_id, professional_intro, cover_letter,
  selected_skills_json, submission_evidence_json)
SELECT id, 'acct_owner', reference_number, company_id, platform_id, role, job_url, canonical_url, external_job_id,
  job_description, job_snapshot_at, discovered_at, submitted_at, status, seniority, employment_type, work_mode, location,
  advertised_salary_min, advertised_salary_max, requested_salary, currency, salary_period, profile_alignment, alignment_notes,
  priority, notes, source, created_at, updated_at, archived_at, revision, merged_into_id, professional_intro, cover_letter,
  selected_skills_json, submission_evidence_json
FROM applications_v4_stash;
DROP TABLE applications_v4_stash;
CREATE UNIQUE INDEX applications_canonical_url_unique ON applications(account_id, canonical_url) WHERE canonical_url IS NOT NULL;
CREATE UNIQUE INDEX applications_external_unique ON applications(account_id, platform_id, external_job_id) WHERE platform_id IS NOT NULL AND external_job_id IS NOT NULL;
CREATE INDEX applications_company ON applications(company_id);
CREATE INDEX applications_merged_into ON applications(merged_into_id);
CREATE INDEX applications_status_date ON applications(account_id, status, submitted_at);

-- Opportunities and their sources: the same job may be on several accounts' radars.
DROP INDEX praxis_opportunity_source_parent;
DROP INDEX praxis_opportunity_sort;
CREATE TABLE praxis_opportunities_v4_stash AS SELECT * FROM praxis_opportunities;
CREATE TABLE praxis_opportunity_sources_v4_stash AS SELECT * FROM praxis_opportunity_sources;
DROP TABLE praxis_opportunity_sources;
DROP TABLE praxis_opportunities;
CREATE TABLE praxis_opportunities (
 id TEXT PRIMARY KEY NOT NULL,
 account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
 canonical_url TEXT NOT NULL,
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
 revision INTEGER NOT NULL DEFAULT 1,
 UNIQUE(account_id, canonical_url)
);
INSERT INTO praxis_opportunities(id, account_id, canonical_url, company, role, seniority, work_mode, location, professional_area,
  employment_type, salary_min, salary_max, currency, salary_period, relevance, published_at, discovered_at, verified_at,
  availability, summary, alignment_reason, blockers, manual_state, personal_notes, application_id, created_at, updated_at, revision)
SELECT id, 'acct_owner', canonical_url, company, role, seniority, work_mode, location, professional_area,
  employment_type, salary_min, salary_max, currency, salary_period, relevance, published_at, discovered_at, verified_at,
  availability, summary, alignment_reason, blockers, manual_state, personal_notes, application_id, created_at, updated_at, revision
FROM praxis_opportunities_v4_stash;

CREATE TABLE praxis_opportunity_sources (
 id TEXT PRIMARY KEY NOT NULL,
 account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
 opportunity_id TEXT NOT NULL REFERENCES praxis_opportunities(id),
 platform TEXT NOT NULL,
 external_id TEXT,
 original_url TEXT NOT NULL,
 canonical_url TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(account_id, canonical_url),
 UNIQUE(account_id, platform, external_id)
);
INSERT INTO praxis_opportunity_sources(id, account_id, opportunity_id, platform, external_id, original_url, canonical_url, created_at)
SELECT id, 'acct_owner', opportunity_id, platform, external_id, original_url, canonical_url, created_at FROM praxis_opportunity_sources_v4_stash;
DROP TABLE praxis_opportunity_sources_v4_stash;
DROP TABLE praxis_opportunities_v4_stash;
CREATE INDEX praxis_opportunity_source_parent ON praxis_opportunity_sources(opportunity_id);
CREATE INDEX praxis_opportunity_sort ON praxis_opportunities(account_id, relevance DESC, discovered_at DESC);

-- Root records reached by ID gain an owner. A row without one is visible to nobody.
ALTER TABLE companies ADD COLUMN account_id TEXT REFERENCES praxis_accounts(id);
UPDATE companies SET account_id = 'acct_owner';
ALTER TABLE knowledge_entries ADD COLUMN account_id TEXT REFERENCES praxis_accounts(id);
UPDATE knowledge_entries SET account_id = 'acct_owner';
CREATE INDEX knowledge_entries_account ON knowledge_entries(account_id, updated_at);
ALTER TABLE evidence ADD COLUMN account_id TEXT REFERENCES praxis_accounts(id);
UPDATE evidence SET account_id = 'acct_owner';
ALTER TABLE praxis_feed_sync_runs ADD COLUMN account_id TEXT REFERENCES praxis_accounts(id);
UPDATE praxis_feed_sync_runs SET account_id = 'acct_owner';
CREATE INDEX praxis_feed_sync_runs_account ON praxis_feed_sync_runs(account_id, started_at);

CREATE TRIGGER praxis_merge_applications BEFORE INSERT ON praxis_application_merges BEGIN
  SELECT CASE WHEN (SELECT count(*) FROM applications WHERE merged_into_id IS NULL AND
    ((id=NEW.source_id AND revision=NEW.source_revision) OR (id=NEW.target_id AND revision=NEW.target_revision))) <> 2
    THEN RAISE(ABORT, 'merge_revision_conflict') END;
  SELECT CASE WHEN (SELECT count(DISTINCT account_id) FROM applications WHERE id IN (NEW.source_id, NEW.target_id)) <> 1
    THEN RAISE(ABORT, 'merge_account_mismatch') END;
  UPDATE questions SET application_id=NEW.target_id WHERE application_id=NEW.source_id;
  UPDATE attachments SET application_id=NEW.target_id WHERE application_id=NEW.source_id;
  UPDATE application_events SET application_id=NEW.target_id WHERE application_id=NEW.source_id;
  INSERT INTO praxis_opportunity_events(id, opportunity_id, event_type, actor, details, created_at)
    SELECT lower(hex(randomblob(16))), id, 'application_merged', 'owner',
      json_object('from', NEW.source_id, 'to', NEW.target_id), NEW.created_at
    FROM praxis_opportunities WHERE application_id=NEW.source_id;
  UPDATE praxis_opportunities SET application_id=NEW.target_id, revision=revision+1, updated_at=NEW.created_at
    WHERE application_id=NEW.source_id;
  UPDATE applications SET merged_into_id=NEW.target_id, revision=revision+1, updated_at=NEW.created_at WHERE id=NEW.source_id;
  UPDATE applications SET revision=revision+1, updated_at=NEW.created_at WHERE id=NEW.target_id;
  INSERT INTO application_events(id,application_id,event_type,event_at,source,description,created_at)
    SELECT NEW.id,NEW.target_id,'duplicate_merged',NEW.created_at,'praxis',
      json_object('source_reference',reference_number,'source_submitted_at',submitted_at,'source_status',status),
      NEW.created_at FROM applications WHERE id=NEW.source_id;
END;

-- An opportunity can only link to an application of the same account.
CREATE TRIGGER praxis_opportunity_link_account BEFORE UPDATE OF application_id ON praxis_opportunities
WHEN NEW.application_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM applications WHERE id = NEW.application_id AND account_id = NEW.account_id)
BEGIN SELECT RAISE(ABORT, 'opportunity_account_mismatch'); END;
CREATE TRIGGER praxis_opportunity_insert_account BEFORE INSERT ON praxis_opportunities
WHEN NEW.application_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM applications WHERE id = NEW.application_id AND account_id = NEW.account_id)
BEGIN SELECT RAISE(ABORT, 'opportunity_account_mismatch'); END;
CREATE TRIGGER praxis_opportunity_source_account BEFORE INSERT ON praxis_opportunity_sources
WHEN NOT EXISTS (SELECT 1 FROM praxis_opportunities WHERE id = NEW.opportunity_id AND account_id = NEW.account_id)
BEGIN SELECT RAISE(ABORT, 'source_account_mismatch'); END;
