-- Ubicación exacta y punto de referencia en Google Maps para anuncios y avisos
ALTER TABLE ads ADD COLUMN location_reference TEXT NOT NULL DEFAULT '';
ALTER TABLE ads ADD COLUMN location_lat REAL
  CHECK (location_lat IS NULL OR (location_lat >= -90 AND location_lat <= 90));
ALTER TABLE ads ADD COLUMN location_lng REAL
  CHECK (location_lng IS NULL OR (location_lng >= -180 AND location_lng <= 180));
ALTER TABLE ads ADD COLUMN maps_url TEXT NOT NULL DEFAULT '';

-- Recrear la vista public_ads para incluir las nuevas columnas de ubicación
DROP VIEW IF EXISTS public_ads;
CREATE VIEW public_ads AS SELECT * FROM ads
  WHERE closed_by_owner=0 AND status IN ('pending','active') AND moderation_status='approved'
    AND starts_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')
    AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now');
