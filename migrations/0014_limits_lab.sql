CREATE TABLE praxis_limits (
  account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
  id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK(provider IN ('gemini','claude','chatgpt')),
  plan TEXT NOT NULL CHECK(length(plan) BETWEEN 1 AND 40),
  characters INTEGER NOT NULL CHECK(typeof(characters)='integer' AND characters BETWEEN 0 AND 3600000),
  bytes INTEGER NOT NULL CHECK(typeof(bytes)='integer' AND bytes BETWEEN characters AND 3*characters),
  files INTEGER NOT NULL CHECK(typeof(files)='integer' AND files BETWEEN 0 AND 10800000),
  skipped INTEGER NOT NULL CHECK(typeof(skipped)='integer' AND skipped BETWEEN 0 AND 10800000),
  redactions INTEGER NOT NULL CHECK(typeof(redactions)='integer' AND redactions BETWEEN 0 AND 10800000),
  outcome TEXT NOT NULL CHECK(outcome IN ('pending','accepted','truncated','refused','rate_limited','unknown')),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=280),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(revision)='integer' AND revision>0),
  request_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_id,id)
);
CREATE INDEX praxis_limits_history ON praxis_limits(account_id,created_at DESC,id DESC);
