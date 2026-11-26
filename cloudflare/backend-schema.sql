CREATE TABLE IF NOT EXISTS remembered_logins (
  token_hash TEXT PRIMARY KEY,
  identity_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS remembered_logins_expiry ON remembered_logins(expires_at);
