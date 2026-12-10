CREATE TABLE IF NOT EXISTS praxis_rate_limits (
  principal TEXT PRIMARY KEY NOT NULL,
  minute INTEGER NOT NULL,
  requests INTEGER NOT NULL CHECK(requests > 0)
);
