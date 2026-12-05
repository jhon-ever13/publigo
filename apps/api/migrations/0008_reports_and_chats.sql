-- Reportes ciudadanos de avisos y conversaciones privadas 1-a-1 en Cloudflare D1
CREATE TABLE IF NOT EXISTS ad_reports (
  id TEXT PRIMARY KEY,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('fraud', 'inappropriate', 'duplicate', 'other')),
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolution_note TEXT NOT NULL DEFAULT '',
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_ad_reports_status ON ad_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ad_reports_ad ON ad_reports(ad_id, reporter_id);

CREATE TABLE IF NOT EXISTS chat_threads (
  id TEXT PRIMARY KEY,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_key TEXT NOT NULL UNIQUE,
  last_message_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(ad_id, buyer_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_threads_owner ON chat_threads(owner_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_threads_buyer ON chat_threads(buyer_id, last_message_at DESC);
