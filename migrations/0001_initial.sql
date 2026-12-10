-- Praxis isolated D1 schema. No personal records belong in migrations.
CREATE TABLE companies (
 id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL CHECK(length(trim(name)) > 0),
 website TEXT, industry TEXT, description TEXT, location TEXT, notes TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE platforms (
 id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE, website TEXT, notes TEXT, created_at TEXT NOT NULL
);
CREATE TABLE applications (
 id TEXT PRIMARY KEY NOT NULL, reference_number INTEGER NOT NULL UNIQUE CHECK(reference_number > 0),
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
 CHECK(advertised_salary_min IS NULL OR advertised_salary_max IS NULL OR advertised_salary_min <= advertised_salary_max)
);
CREATE UNIQUE INDEX applications_canonical_url_unique ON applications(canonical_url) WHERE canonical_url IS NOT NULL;
CREATE UNIQUE INDEX applications_external_unique ON applications(platform_id,external_job_id) WHERE platform_id IS NOT NULL AND external_job_id IS NOT NULL;
CREATE INDEX applications_status_date ON applications(status, submitted_at);
CREATE INDEX applications_company ON applications(company_id);
CREATE TABLE application_events (
 id TEXT PRIMARY KEY NOT NULL, application_id TEXT NOT NULL REFERENCES applications(id), event_type TEXT NOT NULL,
 previous_status TEXT, new_status TEXT, event_at TEXT NOT NULL, description TEXT, source TEXT, created_at TEXT NOT NULL
);
CREATE INDEX application_events_timeline ON application_events(application_id,event_at);
CREATE TABLE questions (
 id TEXT PRIMARY KEY NOT NULL, application_id TEXT NOT NULL REFERENCES applications(id), question_text TEXT NOT NULL,
 question_type TEXT, display_order INTEGER NOT NULL DEFAULT 0, character_limit INTEGER CHECK(character_limit IS NULL OR character_limit > 0),
 required INTEGER CHECK(required IS NULL OR required IN (0,1)), provenance TEXT, verification_status TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX questions_application ON questions(application_id,display_order);
CREATE TABLE answers (
 id TEXT PRIMARY KEY NOT NULL, question_id TEXT NOT NULL UNIQUE REFERENCES questions(id),
 current_version_id TEXT REFERENCES answer_versions(id), submitted_version_id TEXT REFERENCES answer_versions(id),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE answer_versions (
 id TEXT PRIMARY KEY NOT NULL, answer_id TEXT NOT NULL REFERENCES answers(id), version_number INTEGER NOT NULL CHECK(version_number > 0),
 content TEXT NOT NULL, language TEXT, author_type TEXT NOT NULL CHECK(author_type IN ('human','ai_assisted','ai_generated','imported')),
 source_assistant TEXT, provenance TEXT, verification_status TEXT NOT NULL CHECK(verification_status IN ('draft','reviewed','submitted_confirmed','submitted_exact_text_unverified','recovered_summary','unknown')),
 version_notes TEXT, created_at TEXT NOT NULL, UNIQUE(answer_id,version_number)
);
-- History is append-only. Insert a new version instead of changing any historical row.
CREATE TRIGGER answer_versions_no_update BEFORE UPDATE ON answer_versions BEGIN SELECT RAISE(ABORT, 'answer versions are immutable'); END;
CREATE TRIGGER answer_versions_no_delete BEFORE DELETE ON answer_versions BEGIN SELECT RAISE(ABORT, 'answer versions are immutable'); END;
CREATE TRIGGER answer_pointers_valid BEFORE UPDATE OF current_version_id,submitted_version_id ON answers BEGIN
 SELECT CASE WHEN NEW.current_version_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM answer_versions WHERE id=NEW.current_version_id AND answer_id=NEW.id) THEN RAISE(ABORT,'current version belongs to another answer') END;
 SELECT CASE WHEN NEW.submitted_version_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM answer_versions WHERE id=NEW.submitted_version_id AND answer_id=NEW.id AND verification_status IN ('submitted_confirmed','submitted_exact_text_unverified')) THEN RAISE(ABORT,'submitted version must belong to answer and be confirmed') END;
 SELECT CASE WHEN OLD.submitted_version_id IS NOT NULL AND NEW.submitted_version_id IS NOT OLD.submitted_version_id THEN RAISE(ABORT,'submitted pointer is immutable') END;
END;
CREATE TRIGGER answer_initial_pointers_empty BEFORE INSERT ON answers WHEN NEW.current_version_id IS NOT NULL OR NEW.submitted_version_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'insert answer before versions'); END;
CREATE TABLE knowledge_entries (
 id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, language TEXT, provenance TEXT, verification_status TEXT NOT NULL,
 current_version_id TEXT REFERENCES knowledge_versions(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0)
);
CREATE TABLE knowledge_versions (
 id TEXT PRIMARY KEY NOT NULL, entry_id TEXT NOT NULL REFERENCES knowledge_entries(id), version_number INTEGER NOT NULL CHECK(version_number>0),
 content TEXT NOT NULL, provenance TEXT, verification_status TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(entry_id,version_number)
);
CREATE TRIGGER knowledge_versions_no_update BEFORE UPDATE ON knowledge_versions BEGIN SELECT RAISE(ABORT,'knowledge versions are immutable'); END;
CREATE TRIGGER knowledge_versions_no_delete BEFORE DELETE ON knowledge_versions BEGIN SELECT RAISE(ABORT,'knowledge versions are immutable'); END;
CREATE TRIGGER knowledge_pointer_valid BEFORE UPDATE OF current_version_id ON knowledge_entries WHEN NEW.current_version_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM knowledge_versions WHERE id=NEW.current_version_id AND entry_id=NEW.id) BEGIN SELECT RAISE(ABORT,'version belongs to another entry'); END;
CREATE TRIGGER knowledge_initial_pointer_empty BEFORE INSERT ON knowledge_entries WHEN NEW.current_version_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'insert entry before versions'); END;
CREATE TABLE categories (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE);
CREATE TABLE tags (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE);
CREATE TABLE knowledge_categories (entry_id TEXT NOT NULL REFERENCES knowledge_entries(id), category_id TEXT NOT NULL REFERENCES categories(id), PRIMARY KEY(entry_id,category_id));
CREATE TABLE knowledge_tags (entry_id TEXT NOT NULL REFERENCES knowledge_entries(id), tag_id TEXT NOT NULL REFERENCES tags(id), PRIMARY KEY(entry_id,tag_id));
CREATE TABLE competencies (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE, evidence_level TEXT NOT NULL CHECK(evidence_level IN ('conceptual','familiarity','personal_project','formal_professional','unverified')));
CREATE TABLE knowledge_competencies (entry_id TEXT NOT NULL REFERENCES knowledge_entries(id), competency_id TEXT NOT NULL REFERENCES competencies(id), PRIMARY KEY(entry_id,competency_id));
CREATE TABLE knowledge_answers (entry_id TEXT NOT NULL REFERENCES knowledge_entries(id), answer_id TEXT NOT NULL REFERENCES answers(id), PRIMARY KEY(entry_id,answer_id));
CREATE TABLE evidence (id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, description TEXT, url TEXT, provenance TEXT, created_at TEXT NOT NULL);
CREATE TABLE competency_evidence (competency_id TEXT NOT NULL REFERENCES competencies(id), evidence_id TEXT NOT NULL REFERENCES evidence(id), PRIMARY KEY(competency_id,evidence_id));
CREATE TABLE attachments (
 id TEXT PRIMARY KEY NOT NULL, application_id TEXT REFERENCES applications(id), filename TEXT NOT NULL, mime_type TEXT NOT NULL,
 size_bytes INTEGER NOT NULL CHECK(size_bytes >= 0), checksum TEXT NOT NULL, storage_key TEXT NOT NULL UNIQUE,
 document_type TEXT, version INTEGER NOT NULL CHECK(version > 0), created_at TEXT NOT NULL
);
CREATE TABLE idempotency_keys (
 principal TEXT NOT NULL, operation TEXT NOT NULL, key TEXT NOT NULL, request_hash TEXT NOT NULL,
 response_json TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(principal,operation,key)
);
