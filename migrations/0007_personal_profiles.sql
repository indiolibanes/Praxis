CREATE TABLE praxis_personal_profiles (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES praxis_accounts(id) ON DELETE CASCADE,
  details TEXT NOT NULL CHECK (json_valid(details) AND json_type(details) = 'object'),
  private_details TEXT,
  revision INTEGER NOT NULL CHECK (revision > 0)
);

CREATE TABLE praxis_profile_photos (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES praxis_accounts(id) ON DELETE CASCADE,
  jpeg_base64 TEXT NOT NULL CHECK (length(jpeg_base64) BETWEEN 4 AND 28000)
);
