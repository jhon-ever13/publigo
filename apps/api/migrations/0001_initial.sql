-- Migración inicial AnunciaEdge — Cloudflare D1 (SQLite)
-- Consistencia fuerte para usuarios, anuncios, campañas, matches y moderación

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT CHECK(role IN ('client', 'mype', 'admin')) NOT NULL DEFAULT 'client',
  district TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT CHECK(type IN ('offer', 'need')) NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  district TEXT NOT NULL,
  price_pen REAL NOT NULL CHECK(price_pen >= 0),
  status TEXT CHECK(status IN ('pending', 'active', 'paused', 'rejected', 'expired')) NOT NULL DEFAULT 'pending',
  is_featured INTEGER NOT NULL DEFAULT 0 CHECK(is_featured IN (0, 1)),
  media_keys TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  workflow_instance_id TEXT,
  days_duration INTEGER NOT NULL CHECK(days_duration IN (3, 7, 15)),
  amount_pen REAL NOT NULL CHECK(amount_pen > 0),
  payment_status TEXT CHECK(payment_status IN ('pending', 'paid', 'failed')) NOT NULL DEFAULT 'pending',
  payment_reference TEXT,
  starts_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ad_matches (
  id TEXT PRIMARY KEY,
  source_ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  matched_ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  score REAL NOT NULL CHECK(score >= 0 AND score <= 1),
  notified INTEGER NOT NULL DEFAULT 0 CHECK(notified IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(source_ad_id, matched_ad_id)
);

CREATE TABLE IF NOT EXISTS moderation_logs (
  id TEXT PRIMARY KEY,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  verdict TEXT CHECK(verdict IN ('approved', 'rejected', 'flagged')) NOT NULL,
  reason TEXT NOT NULL,
  ai_confidence REAL NOT NULL DEFAULT 0.9,
  reviewed_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Índices compuestos optimizados para el catálogo hiperlocal de Ayacucho
CREATE INDEX IF NOT EXISTS idx_ads_catalog
  ON ads(status, district, type, category, is_featured DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ads_featured
  ON ads(status, is_featured DESC, district, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ads_user
  ON ads(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_campaigns_ad
  ON campaigns(ad_id, payment_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_matches_source
  ON ad_matches(source_ad_id, score DESC);

CREATE INDEX IF NOT EXISTS idx_moderation_ad
  ON moderation_logs(ad_id, created_at DESC);
