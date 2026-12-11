CREATE TABLE praxis_watchdog_mail_sources (
  account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
  mode TEXT NOT NULL CHECK(mode IN ('workspace','legacy')),
  mailbox_id TEXT NOT NULL,
  since TEXT NOT NULL,
  live_since TEXT NOT NULL,
  cursor TEXT CHECK(cursor IS NULL OR json_valid(cursor)),
  history_cursor TEXT CHECK(history_cursor IS NULL OR json_valid(history_cursor)),
  history_done INTEGER NOT NULL DEFAULT 0 CHECK(history_done IN (0,1)),
  history_retry_at TEXT,
  history_failures INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  next_run TEXT NOT NULL,
  synced_at TEXT,
  failures INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(account_id,mode,mailbox_id)
);
CREATE INDEX praxis_watchdog_mail_ready ON praxis_watchdog_mail_sources(next_run);

CREATE TABLE praxis_watchdog_evidence (
  account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
  id TEXT NOT NULL,
  content_key TEXT NOT NULL,
  data TEXT NOT NULL CHECK(json_valid(data)),
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','reviewed','dismissed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_id,id),
  UNIQUE(account_id,content_key)
);
CREATE INDEX praxis_watchdog_evidence_recent ON praxis_watchdog_evidence(account_id,updated_at);

CREATE TABLE praxis_watchdog_mail_matches (
  account_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  mailbox_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  PRIMARY KEY(account_id,mode,mailbox_id,evidence_id),
  FOREIGN KEY(account_id,mode,mailbox_id)
    REFERENCES praxis_watchdog_mail_sources(account_id,mode,mailbox_id) ON DELETE CASCADE,
  FOREIGN KEY(account_id,evidence_id)
    REFERENCES praxis_watchdog_evidence(account_id,id) ON DELETE CASCADE
);
CREATE INDEX praxis_watchdog_matches_evidence ON praxis_watchdog_mail_matches(account_id,evidence_id);

CREATE TRIGGER praxis_watchdog_disconnect AFTER DELETE ON praxis_webmail_mailboxes BEGIN
  DELETE FROM praxis_watchdog_mail_sources WHERE account_id=OLD.account_id AND mode='workspace' AND mailbox_id=OLD.id;
END;

CREATE TRIGGER praxis_watchdog_evidence_review AFTER UPDATE OF state ON praxis_watchdog_evidence
WHEN NEW.state IS NOT OLD.state BEGIN
  INSERT INTO praxis_watchdog_audit(account_id, entity, entity_id, action, at)
    VALUES (NEW.account_id, 'mail_evidence', NEW.id, NEW.state, NEW.updated_at);
END;
