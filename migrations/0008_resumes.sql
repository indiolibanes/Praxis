-- One structured résumé per account: experiences, education, courses, skills,
-- languages and job-search preferences. Personal identifiers stay in the profile.
CREATE TABLE praxis_resumes (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES praxis_accounts(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (json_valid(content) AND json_type(content) = 'object' AND length(content) <= 120000),
  revision INTEGER NOT NULL CHECK (revision > 0),
  updated_at TEXT NOT NULL
);
