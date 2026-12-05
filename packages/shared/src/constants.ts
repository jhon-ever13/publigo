export const AYACUCHO_DISTRICTS = [
  'Huamanga',
  'San Juan Bautista',
  'Carmen Alto',
  'Jesús Nazareno',
  'Andrés Avelino Cáceres',
] as const;

export type AyacuchoDistrict = (typeof AYACUCHO_DISTRICTS)[number];

export const AD_CATEGORIES = [
  'Eventos y actividades',
  'Empleos y convocatorias',
  'Alquileres e inmuebles',
  'Servicios profesionales y técnicos',
  'Promociones y descuentos',
  'Avisos urgentes',
  'Comunicados y anuncios generales',
  'Vivienda y Cuartos',
  'Tecnología y Reparaciones',
  'Gastronomía y Delivery',
  'Servicios Técnicos',
  'Educación y Clases',
  'Comercio y Tiendas',
  'Transporte y Mudanzas',
  'Salud y Bienestar',
  'Eventos y Fotografía',
  'Otros',
] as const;

export type AdCategory = (typeof AD_CATEGORIES)[number];

export const AD_TYPES = ['offer', 'need'] as const;
export type AdType = (typeof AD_TYPES)[number];

export const AD_STATUSES = ['pending', 'scheduled', 'active', 'paused', 'rejected', 'expired'] as const;
export type AdStatus = (typeof AD_STATUSES)[number];
export const DEFAULT_AD_DURATION_DAYS = 30;

export const USER_ROLES = ['client', 'mype', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const CAMPAIGN_PLANS = {
  3: { days: 3, amountPen: 9.9, label: 'Impulso 3 días' },
  7: { days: 7, amountPen: 19.9, label: 'Destacado 7 días' },
  15: { days: 15, amountPen: 34.9, label: 'Máximo 15 días' },
} as const;

export type CampaignDuration = keyof typeof CAMPAIGN_PLANS;

export const MAX_AD_IMAGES = 5;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/webp',
  'image/jpeg',
  'image/png',
] as const;

export const SEMANTIC_MATCH_THRESHOLD = 0.75;

// Cloudflare Turnstile official always-pass test keys for local dev
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';
export const TURNSTILE_TEST_SECRET_KEY = '1x0000000000000000000000000000000AA';

/**
 * Normaliza variaciones de escritura de distritos de Ayacucho (sin tildes, espacios, mayúsculas).
 */
export function normalizeDistrict(input: string): AyacuchoDistrict | null {
  const cleaned = input
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

  const mapping: Record<string, AyacuchoDistrict> = {
    huamanga: 'Huamanga',
    'ayacucho': 'Huamanga',
    'san juan bautista': 'San Juan Bautista',
    'san juan': 'San Juan Bautista',
    'carmen alto': 'Carmen Alto',
    'jesus nazareno': 'Jesús Nazareno',
    'andres avelino caceres': 'Andrés Avelino Cáceres',
    'andres avelino caceres dorregaray': 'Andrés Avelino Cáceres',
    'caceres': 'Andrés Avelino Cáceres',
  };

  return mapping[cleaned] ?? null;
}

export function calculateCtr(impressions: number, clicks: number): number {
  if (impressions <= 0 || clicks <= 0) return 0;
  return Number(((clicks / impressions) * 100).toFixed(2));
}

const GOOGLE_MAPS_HOSTS = new Set([
  'maps.google.com',
  'www.google.com',
  'google.com',
  'maps.app.goo.gl',
  'goo.gl',
]);

/**
 * Valida que una URL corresponda a un dominio oficial de Google Maps (previene XSS / phishing).
 */
export function isValidGoogleMapsUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value) return true;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!GOOGLE_MAPS_HOSTS.has(host)) return false;
    if ((host === 'www.google.com' || host === 'google.com') && !parsed.pathname.startsWith('/maps')) {
      return false;
    }
    if (host === 'goo.gl' && !parsed.pathname.startsWith('/maps')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Extrae latitud y longitud de una URL estándar de Google Maps si contiene `@lat,lng` o `q=lat,lng`.
 */
export function extractCoordsFromMapsUrl(raw: string): { lat: number; lng: number } | null {
  const value = raw.trim();
  if (!value) return null;
  const atMatch = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(value);
  const queryMatch = /[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(value);
  const match = atMatch ?? queryMatch;
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

/**
 * Construye una URL pública segura de Google Maps a partir de coordenadas, URL guardada o referencia + distrito.
 */
export function buildGoogleMapsUrl(input: {
  mapsUrl?: string | null;
  locationLat?: number | null;
  locationLng?: number | null;
  locationReference?: string | null;
  district?: string | null;
}): string | null {
  const direct = input.mapsUrl?.trim();
  if (direct && isValidGoogleMapsUrl(direct)) {
    return direct;
  }
  if (
    typeof input.locationLat === 'number' &&
    typeof input.locationLng === 'number' &&
    Number.isFinite(input.locationLat) &&
    Number.isFinite(input.locationLng)
  ) {
    return `https://www.google.com/maps/search/?api=1&query=${input.locationLat},${input.locationLng}`;
  }
  const ref = input.locationReference?.trim();
  if (ref) {
    const query = [ref, input.district, 'Ayacucho, Perú'].filter(Boolean).join(', ');
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }
  return null;
}

export function buildGoogleMapsEmbedUrl(lat: number, lng: number): string {
  return `https://maps.google.com/maps?q=${lat},${lng}&z=16&output=embed`;
}
