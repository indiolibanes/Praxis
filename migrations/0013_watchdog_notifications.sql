CREATE TABLE praxis_watchdog_push_devices (
  account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
  id TEXT NOT NULL,
  encrypted TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(account_id,id)
);

CREATE TABLE praxis_watchdog_push_deliveries (
  account_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  due_on TEXT NOT NULL,
  offset_days INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','sent','expired')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_run TEXT NOT NULL,
  PRIMARY KEY(account_id,device_id,subscription_id,kind,due_on,offset_days),
  FOREIGN KEY(account_id,device_id) REFERENCES praxis_watchdog_push_devices(account_id,id) ON DELETE CASCADE,
  FOREIGN KEY(account_id,subscription_id,kind,due_on,offset_days)
    REFERENCES praxis_watchdog_alerts(account_id,subscription_id,kind,due_on,offset_days) ON DELETE CASCADE
);
CREATE INDEX praxis_watchdog_push_ready ON praxis_watchdog_push_deliveries(state,next_run);
CREATE INDEX praxis_watchdog_push_alert ON praxis_watchdog_push_deliveries(account_id,subscription_id,kind,due_on,offset_days);

CREATE TABLE praxis_watchdog_digests (
  account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
  period TEXT NOT NULL,
  created_at TEXT NOT NULL,
  upcoming INTEGER NOT NULL,
  open_alerts INTEGER NOT NULL,
  email_state TEXT NOT NULL DEFAULT 'disabled' CHECK(email_state IN ('disabled','queued','sending','sent','expired')),
  attempts INTEGER NOT NULL DEFAULT 0,
  recipient_hash TEXT,
  next_run TEXT NOT NULL,
  PRIMARY KEY(account_id,period)
);
CREATE INDEX praxis_watchdog_digest_ready ON praxis_watchdog_digests(email_state,next_run);
