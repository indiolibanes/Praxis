CREATE TABLE praxis_webmail_mailboxes (
  account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
  id TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  label TEXT NOT NULL,
  provider TEXT NOT NULL CHECK(provider IN ('gmail', 'custom')),
  credentials TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(account_id, id),
  UNIQUE(account_id, email)
);

CREATE TABLE praxis_webmail_sends (
  account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
  mailbox_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending', 'sent', 'rejected', 'uncertain')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(account_id, mailbox_id, request_id)
);
