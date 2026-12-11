CREATE TABLE praxis_watchdog_subscriptions (
  account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
  id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  data TEXT NOT NULL CHECK(json_valid(data)),
  request_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_id, id)
);

CREATE TABLE praxis_watchdog_cases (
  account_id TEXT NOT NULL,
  id TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  data TEXT NOT NULL CHECK(json_valid(data)),
  request_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_id, id),
  FOREIGN KEY(account_id, subscription_id)
    REFERENCES praxis_watchdog_subscriptions(account_id, id) ON DELETE CASCADE
);
CREATE INDEX praxis_watchdog_cases_subscription ON praxis_watchdog_cases(account_id, subscription_id);

CREATE TABLE praxis_watchdog_ledger (
  account_id TEXT NOT NULL,
  id TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK(json_valid(data)),
  request_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(account_id, id),
  FOREIGN KEY(account_id, subscription_id)
    REFERENCES praxis_watchdog_subscriptions(account_id, id) ON DELETE CASCADE
);
CREATE INDEX praxis_watchdog_ledger_subscription ON praxis_watchdog_ledger(account_id, subscription_id);

CREATE TABLE praxis_watchdog_settings (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES praxis_accounts(id),
  revision INTEGER NOT NULL CHECK(revision > 0),
  data TEXT NOT NULL CHECK(json_valid(data)),
  updated_at TEXT NOT NULL
);

CREATE TABLE praxis_watchdog_alerts (
  account_id TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('renewal','trial')),
  due_on TEXT NOT NULL,
  offset_days INTEGER NOT NULL CHECK(offset_days BETWEEN 0 AND 365),
  severity TEXT NOT NULL CHECK(severity IN ('info','attention','urgent','critical')),
  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','snoozed','resolved','dismissed')),
  snoozed_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_id, subscription_id, kind, due_on, offset_days),
  FOREIGN KEY(account_id, subscription_id)
    REFERENCES praxis_watchdog_subscriptions(account_id, id) ON DELETE CASCADE
);

CREATE TABLE praxis_watchdog_runs (
  scheduled_at TEXT PRIMARY KEY NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('running','completed','failed')),
  attempts INTEGER NOT NULL CHECK(attempts BETWEEN 1 AND 3),
  updated_at TEXT NOT NULL
);

CREATE TABLE praxis_watchdog_audit (
  id INTEGER PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES praxis_accounts(id),
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX praxis_watchdog_audit_account ON praxis_watchdog_audit(account_id, at);

CREATE TRIGGER praxis_watchdog_subscription_created AFTER INSERT ON praxis_watchdog_subscriptions BEGIN
  INSERT INTO praxis_watchdog_audit(account_id, entity, entity_id, action, at)
    VALUES (NEW.account_id, 'subscription', NEW.id, 'created', NEW.created_at);
END;
CREATE TRIGGER praxis_watchdog_subscription_updated AFTER UPDATE ON praxis_watchdog_subscriptions BEGIN
  INSERT INTO praxis_watchdog_audit(account_id, entity, entity_id, action, at)
    VALUES (NEW.account_id, 'subscription', NEW.id, 'updated', NEW.updated_at);
  UPDATE praxis_watchdog_alerts SET state='resolved', snoozed_until=NULL, updated_at=NEW.updated_at
    WHERE account_id=NEW.account_id AND subscription_id=NEW.id AND state IN ('open','snoozed')
    AND (
      (kind='trial' AND (json_extract(OLD.data,'$.trialEndOn') IS NOT json_extract(NEW.data,'$.trialEndOn')
        OR json_extract(NEW.data,'$.status') != 'trial'))
      OR (kind='renewal' AND (
        json_extract(OLD.data,'$.nextRenewalOn') IS NOT json_extract(NEW.data,'$.nextRenewalOn')
        OR json_extract(OLD.data,'$.intervalCount') IS NOT json_extract(NEW.data,'$.intervalCount')
        OR json_extract(OLD.data,'$.intervalUnit') IS NOT json_extract(NEW.data,'$.intervalUnit')
        OR json_extract(NEW.data,'$.autoRenew') = 0
        OR json_extract(NEW.data,'$.status') IN ('cancelled','expired','renewal_disabled')
      ))
    );
END;
CREATE TRIGGER praxis_watchdog_subscription_deleted AFTER DELETE ON praxis_watchdog_subscriptions BEGIN
  INSERT INTO praxis_watchdog_audit(account_id, entity, entity_id, action, at)
    VALUES (OLD.account_id, 'subscription', OLD.id, 'deleted', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER praxis_watchdog_case_created AFTER INSERT ON praxis_watchdog_cases BEGIN
  INSERT INTO praxis_watchdog_audit(account_id, entity, entity_id, action, at)
    VALUES (NEW.account_id, 'case', NEW.id, 'created', NEW.created_at);
END;
CREATE TRIGGER praxis_watchdog_case_updated AFTER UPDATE ON praxis_watchdog_cases BEGIN
  INSERT INTO praxis_watchdog_audit(account_id, entity, entity_id, action, at)
    VALUES (NEW.account_id, 'case', NEW.id, 'updated', NEW.updated_at);
END;
CREATE TRIGGER praxis_watchdog_ledger_created AFTER INSERT ON praxis_watchdog_ledger BEGIN
  INSERT INTO praxis_watchdog_audit(account_id, entity, entity_id, action, at)
    VALUES (NEW.account_id, 'ledger', NEW.id, 'created', NEW.created_at);
END;
CREATE TRIGGER praxis_watchdog_alert_updated AFTER UPDATE OF state ON praxis_watchdog_alerts
WHEN NEW.state IS NOT OLD.state BEGIN
  INSERT INTO praxis_watchdog_audit(account_id, entity, entity_id, action, at)
    VALUES (NEW.account_id, 'alert', NEW.subscription_id || '/' || NEW.kind || '/' || NEW.due_on || '/' || NEW.offset_days, NEW.state, NEW.updated_at);
END;

CREATE TRIGGER praxis_watchdog_price_updated AFTER UPDATE ON praxis_watchdog_subscriptions
WHEN json_type(OLD.data,'$.amount')='object' AND json_type(NEW.data,'$.amount')='object'
  AND (json_extract(OLD.data,'$.amount.minor') IS NOT json_extract(NEW.data,'$.amount.minor')
    OR json_extract(OLD.data,'$.amount.currency') IS NOT json_extract(NEW.data,'$.amount.currency'))
BEGIN
  INSERT INTO praxis_watchdog_ledger(account_id,id,subscription_id,data,request_hash,created_at)
    VALUES(NEW.account_id,'price_' || lower(hex(randomblob(16))),NEW.id,
    json_object('kind','price_change','amount',json_extract(NEW.data,'$.amount'),
      'previousAmount',json_extract(OLD.data,'$.amount'),'occurredAt',NEW.updated_at,
      'notes',NULL,'documents',json_array()),'internal',NEW.updated_at);
END;

CREATE TRIGGER praxis_watchdog_settings_created AFTER INSERT ON praxis_watchdog_settings BEGIN
  INSERT INTO praxis_watchdog_audit(account_id,entity,entity_id,action,at)
    VALUES(NEW.account_id,'settings','preferences','created',NEW.updated_at);
END;
CREATE TRIGGER praxis_watchdog_settings_updated AFTER UPDATE ON praxis_watchdog_settings BEGIN
  INSERT INTO praxis_watchdog_audit(account_id,entity,entity_id,action,at)
    VALUES(NEW.account_id,'settings','preferences','updated',NEW.updated_at);
END;
