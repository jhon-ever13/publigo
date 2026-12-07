export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string;
}

interface GoogleJwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface GoogleJwtPayload {
  iss?: string;
  aud?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  given_name?: string;
  picture?: string;
  exp?: number;
  nbf?: number;
}

interface GoogleJwk extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const VALID_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const CLOCK_SKEW_SECONDS = 60;

let cachedKeys: GoogleJwk[] = [];
let cachedUntilMs = 0;

function base64UrlToUint8Array(segment: string): Uint8Array {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padding = '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(normalized + padding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJsonSegment<T>(segment: string): T | null {
  try {
    const bytes = base64UrlToUint8Array(segment);
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

async function fetchGoogleJwks(forceRefresh = false): Promise<GoogleJwk[]> {
  const now = Date.now();
  if (!forceRefresh && cachedKeys.length > 0 && now < cachedUntilMs) {
    return cachedKeys;
  }

  const response = await fetch(GOOGLE_JWKS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`No se pudieron obtener las llaves públicas de Google (${response.status})`);
  }

  const data = (await response.json()) as { keys?: GoogleJwk[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  if (keys.length === 0) {
    throw new Error('Google JWKS no devolvió llaves válidas');
  }

  const cacheControl = response.headers.get('cache-control') ?? '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSeconds = maxAgeMatch ? Math.min(Math.max(Number(maxAgeMatch[1]), 60), 86400) : 3600;

  cachedKeys = keys;
  cachedUntilMs = now + ttlSeconds * 1000;
  return keys;
}

export async function verifyGoogleIdToken(
  credential: string,
  expectedClientId: string,
  options?: {
    jwksProvider?: (forceRefresh: boolean) => Promise<GoogleJwk[]>;
    nowSeconds?: number;
  },
): Promise<GoogleProfile> {
  const parts = credential.split('.');
  if (parts.length !== 3) {
    throw new Error('Formato de token de Google inválido');
  }

  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeJsonSegment<GoogleJwtHeader>(headerSeg);
  const payload = decodeJsonSegment<GoogleJwtPayload>(payloadSeg);
  if (!header || !payload) {
    throw new Error('No se pudo decodificar el token de Google');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algoritmo o identificador de llave de Google no soportado');
  }

  if (!payload.iss || !VALID_ISSUERS.has(payload.iss)) {
    throw new Error('Emisor del token de Google inválido');
  }

  if (!payload.aud || payload.aud !== expectedClientId) {
    throw new Error('El token de Google no corresponde a esta aplicación');
  }

  const now = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp + CLOCK_SKEW_SECONDS < now) {
    throw new Error('El token de Google expiró. Intenta nuevamente.');
  }
  if (typeof payload.nbf === 'number' && payload.nbf - CLOCK_SKEW_SECONDS > now) {
    throw new Error('El token de Google aún no es válido');
  }

  const getKeys = options?.jwksProvider ?? fetchGoogleJwks;
  let keys = await getKeys(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await getKeys(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('No se encontró la llave pública correspondiente en Google');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const signingInput = new TextEncoder().encode(`${headerSeg}.${payloadSeg}`);
  const signature = base64UrlToUint8Array(sigSeg);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signature,
    signingInput,
  );
  if (!valid) {
    throw new Error('Firma criptográfica del token de Google inválida');
  }

  const email = payload.email?.trim().toLowerCase();
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  if (!payload.sub || !email || !emailVerified) {
    throw new Error('Tu cuenta de Google debe tener un correo verificado');
  }

  const fallbackName = email.split('@')[0]?.replace(/[._-]+/g, ' ').trim() || 'Usuario PubliGo';
  const name = (payload.name?.trim() || payload.given_name?.trim() || fallbackName).slice(0, 80);

  return {
    sub: payload.sub,
    email,
    emailVerified,
    name: name.length >= 2 ? name : 'Usuario PubliGo',
    ...(payload.picture ? { picture: payload.picture } : {}),
  };
}
