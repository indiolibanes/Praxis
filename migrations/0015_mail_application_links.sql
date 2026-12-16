-- The composite parent key makes account ownership a database invariant.
CREATE UNIQUE INDEX applications_account_identity ON applications(account_id, id);

CREATE TABLE praxis_mail_application_links (
  account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
  link_id TEXT NOT NULL CHECK(length(link_id)=36),
  mailbox_id TEXT NOT NULL CHECK(length(mailbox_id) BETWEEN 1 AND 128),
  message_ref TEXT NOT NULL CHECK(length(message_ref)=64 AND message_ref NOT GLOB '*[^0-9a-f]*'),
  application_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(revision)='integer' AND revision>0),
  confirmed_event_id TEXT CHECK(confirmed_event_id IS NULL OR length(confirmed_event_id)=36),
  PRIMARY KEY(account_id, message_ref),
  UNIQUE(account_id, link_id),
  FOREIGN KEY(account_id, application_id) REFERENCES applications(account_id, id) ON DELETE RESTRICT
);
CREATE INDEX mail_links_application ON praxis_mail_application_links(account_id, application_id, link_id);
