-- Estado de cuenta de usuario para bloqueo/suspensión administrativa en D1
ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'suspended'));
ALTER TABLE users ADD COLUMN suspended_at TEXT;

CREATE INDEX IF NOT EXISTS idx_users_status_created ON users(status, created_at DESC);
