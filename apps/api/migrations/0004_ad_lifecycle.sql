-- Instantes UTC ISO 8601 de longitud fija. Las dos cadenas vacías solo se
-- admiten al insertar desde un cliente SQL anterior (el trigger las completa).
ALTER TABLE ads ADD COLUMN starts_at TEXT NOT NULL DEFAULT '';
ALTER TABLE ads ADD COLUMN expires_at TEXT NOT NULL DEFAULT ''
  CHECK ((starts_at = '' AND expires_at = '') OR
    (strftime('%Y-%m-%dT%H:%M:%fZ', starts_at) IS starts_at AND
     strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) IS expires_at AND starts_at < expires_at));
ALTER TABLE ads ADD COLUMN moderation_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (moderation_status IN ('pending','approved','rejected'));
ALTER TABLE ads ADD COLUMN revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0);
ALTER TABLE ads ADD COLUMN last_lifecycle_attempt INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ads ADD COLUMN matched_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE moderation_logs ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;

-- Conservar la disponibilidad previa. Los anuncios abiertos tienen un plazo
-- de transición de 30 días; un cierre histórico conserva su fecha y motivo.
UPDATE ads
SET starts_at = CASE WHEN status = 'expired' THEN
      min(strftime('%Y-%m-%dT%H:%M:%fZ', created_at), strftime('%Y-%m-%dT%H:%M:%fZ', updated_at, '-1 second'))
    ELSE strftime('%Y-%m-%dT%H:%M:%fZ', created_at) END,
    expires_at = CASE WHEN status = 'expired' THEN strftime('%Y-%m-%dT%H:%M:%fZ', updated_at)
    ELSE strftime('%Y-%m-%dT%H:%M:%fZ', max(julianday('now'), julianday(created_at)), '+30 days') END,
    matched_revision = CASE WHEN status IN ('active','paused') THEN 1 ELSE 0 END,
    moderation_status = CASE WHEN status IN ('active','paused') THEN 'approved'
      WHEN status = 'rejected' THEN 'rejected' ELSE 'pending' END;

CREATE INDEX idx_ads_expiration ON ads(expires_at)
  WHERE closed_by_owner=0 AND status IN ('pending','active','paused','rejected');
CREATE INDEX idx_ads_activation ON ads(starts_at)
  WHERE closed_by_owner=0 AND status='pending' AND moderation_status='approved';
CREATE INDEX idx_ads_lifecycle_retry ON ads(last_lifecycle_attempt, id)
  WHERE closed_by_owner=0 AND (moderation_status='pending' OR matched_revision<>revision);

CREATE VIEW public_ads AS SELECT * FROM ads
  WHERE closed_by_owner=0 AND status IN ('pending','active') AND moderation_status='approved'
    AND starts_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')
    AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now');

CREATE TABLE ad_lifecycle_events (
  id INTEGER PRIMARY KEY,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  previous_status TEXT,
  status TEXT NOT NULL,
  previous_moderation_status TEXT,
  moderation_status TEXT NOT NULL,
  previous_starts_at TEXT,
  starts_at TEXT NOT NULL,
  previous_expires_at TEXT,
  expires_at TEXT NOT NULL,
  revision INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_ad_lifecycle_events ON ad_lifecycle_events(ad_id, id DESC);
INSERT INTO ad_lifecycle_events (ad_id,event_type,status,moderation_status,starts_at,expires_at,revision)
  SELECT id,'migrated',status,moderation_status,starts_at,expires_at,revision FROM ads;

CREATE TRIGGER ad_lifecycle_created AFTER INSERT ON ads
BEGIN
  UPDATE ads SET last_lifecycle_attempt=unixepoch() WHERE id=NEW.id;
  UPDATE ads SET starts_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    expires_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','+30 days'),
    moderation_status=CASE WHEN status IN ('active','paused') THEN 'approved'
      WHEN status='rejected' THEN 'rejected' ELSE moderation_status END
    WHERE id=NEW.id AND starts_at='';
  INSERT INTO ad_lifecycle_events (ad_id,event_type,status,moderation_status,starts_at,expires_at,revision)
    SELECT id,'created',status,moderation_status,starts_at,expires_at,revision FROM ads WHERE id=NEW.id;
END;

CREATE TRIGGER ad_revision_attempt AFTER UPDATE OF revision ON ads
WHEN NEW.revision<>OLD.revision
BEGIN
  UPDATE ads SET last_lifecycle_attempt=unixepoch() WHERE id=NEW.id;
END;

CREATE TRIGGER ad_lifecycle_window_required BEFORE UPDATE OF starts_at,expires_at ON ads
WHEN NEW.starts_at='' OR NEW.expires_at=''
BEGIN
  SELECT RAISE(ABORT, 'La vigencia del aviso es obligatoria');
END;

CREATE TRIGGER ad_lifecycle_changed AFTER UPDATE ON ads
WHEN OLD.starts_at<>'' AND (NEW.status<>OLD.status OR NEW.moderation_status<>OLD.moderation_status
  OR NEW.revision<>OLD.revision OR NEW.starts_at<>OLD.starts_at OR NEW.expires_at<>OLD.expires_at
  OR NEW.closed_by_owner<>OLD.closed_by_owner OR NEW.sold<>OLD.sold)
BEGIN
  INSERT INTO ad_lifecycle_events (ad_id,event_type,previous_status,status,previous_moderation_status,
    moderation_status,previous_starts_at,starts_at,previous_expires_at,expires_at,revision)
  VALUES (NEW.id,CASE
    WHEN NEW.sold>OLD.sold THEN 'sold'
    WHEN NEW.closed_by_owner>OLD.closed_by_owner THEN 'closed'
    WHEN NEW.expires_at<>OLD.expires_at OR NEW.starts_at<>OLD.starts_at THEN 'renewed'
    WHEN NEW.revision<>OLD.revision THEN 'edited'
    WHEN NEW.status='expired' THEN 'expired'
    WHEN NEW.moderation_status<>OLD.moderation_status THEN NEW.moderation_status
    WHEN NEW.status='active' THEN 'activated'
    WHEN NEW.status='paused' THEN 'paused'
    WHEN NEW.status='pending' AND NEW.moderation_status='approved' THEN 'scheduled'
    ELSE NEW.status END,
    CASE WHEN OLD.status='pending' AND OLD.moderation_status='approved' THEN 'scheduled' ELSE OLD.status END,
    CASE WHEN NEW.status='pending' AND NEW.moderation_status='approved' THEN 'scheduled' ELSE NEW.status END,
    OLD.moderation_status,NEW.moderation_status,OLD.starts_at,NEW.starts_at,OLD.expires_at,NEW.expires_at,NEW.revision);
END;
