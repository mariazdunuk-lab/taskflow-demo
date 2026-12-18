CREATE TABLE login_limits (
  email_hash TEXT PRIMARY KEY NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 5),
  reset_at INTEGER NOT NULL
);

CREATE INDEX idx_login_limits_reset ON login_limits(reset_at);
