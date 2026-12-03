import { Hono } from 'hono';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_AD_IMAGES,
  MAX_IMAGE_BYTES,
  createAdSchema,
  listAdsQuerySchema,
  updateAdSchema,
  type AdDTO,
  type AdQueueEvent,
} from '@anunciaedge/shared';
import type { AppEnv } from '../env.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { verifyTurnstileToken } from '../middleware/turnstile.js';
import {
  AD_DETAIL_TTL_SECONDS,
  CATALOG_LIST_TTL_SECONDS,
  FEATURED_LIST_TTL_SECONDS,
  buildCatalogCacheKey,
  getCachedJson,
  invalidateCatalogCache,
  setCachedJson,
} from '../services/cache.js';
import { trackAdMetric } from '../services/metrics.js';

export interface AdRow {
  id: string;
  user_id: string;
  author_name?: string;
  type: 'offer' | 'need';
  title: string;
  description: string;
  category: AdDTO['category'];
  district: AdDTO['district'];
  price_pen: number;
  status: AdDTO['status'];
  is_featured: number;
  closed_by_owner?: number;
  sold?: number;
  media_keys: string;
  created_at: string;
  updated_at?: string;
}

export function mapAdRowToDTO(row: AdRow, similarityScore?: number): AdDTO {
  let mediaKeys: string[] = [];
  try {
    const parsed = JSON.parse(row.media_keys || '[]');
    if (Array.isArray(parsed)) {
      mediaKeys = parsed.filter((k): k is string => typeof k === 'string');
    }
  } catch {
    mediaKeys = [];
  }

  return {
    id: row.id,
    userId: row.user_id,
    authorName: row.author_name,
    type: row.type,
    title: row.title,
    description: row.description,
    category: row.category,
    district: row.district,
    pricePen: Number(row.price_pen),
    status: row.status,
    isFeatured: row.is_featured === 1,
    closedByOwner: row.closed_by_owner === 1,
    sold: row.sold === 1,
    mediaKeys,
    mediaUrls: mediaKeys.map((k) => `/api/media/${encodeURIComponent(k)}`),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(similarityScore !== undefined ? { similarityScore } : {}),
  };
}

function getExtensionForMime(mime: string): string {
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/png') return 'png';
  return 'jpg';
}

interface UploadedFile {
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

function isUploadedFile(value: unknown): value is UploadedFile {
  return (
    typeof value === 'object' &&
    value !== null &&
    'arrayBuffer' in value &&
    typeof (value as UploadedFile).arrayBuffer === 'function' &&
    'size' in value &&
    typeof (value as UploadedFile).size === 'number'
  );
}

export const adsRoutes = new Hono<AppEnv>();

/**
 * GET /api/ads — Listado filtrado con caché en Workers KV (`CATALOG_KV`) y fallback en D1 (RF-02, RF-06, RNF-01).
 */
adsRoutes.get('/', optionalAuth, async (c) => {
  const start = Date.now();
  const parsed = listAdsQuerySchema.safeParse({
    type: c.req.query('type'),
    category: c.req.query('category'),
    district: c.req.query('district'),
    featured: c.req.query('featured'),
    q: c.req.query('q'),
    page: c.req.query('page'),
    limit: c.req.query('limit'),
  });

  if (!parsed.success) {
    return c.json({ error: 'Parámetros de búsqueda inválidos', details: parsed.error.flatten() }, 400);
  }

  const query = parsed.data;
  const cacheKey = await buildCatalogCacheKey(c.env.CATALOG_KV, query);

  type CatalogResponse = {
    items: AdDTO[];
    pagination: { page: number; limit: number; total: number };
    cache: 'HIT' | 'MISS';
  };

  const cached = await getCachedJson<Omit<CatalogResponse, 'cache'>>(c.env.CATALOG_KV, cacheKey);
  if (cached) {
    c.header('X-Cache', 'HIT');
    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    const latency = Date.now() - start;
    for (const item of cached.items.slice(0, 10)) {
      trackAdMetric(c.env, {
        adId: item.id,
        eventType: 'impression',
        district: item.district,
        latencyMs: latency,
      });
    }
    return c.json({ ...cached, cache: 'HIT' });
  }

  const where: string[] = ["a.status = 'active'"];
  const bindings: unknown[] = [];

  if (query.type) {
    where.push('a.type = ?');
    bindings.push(query.type);
  }
  if (query.category) {
    where.push('a.category = ?');
    bindings.push(query.category);
  }
  if (query.district) {
    where.push('a.district = ?');
    bindings.push(query.district);
  }
  if (query.featured) {
    where.push('a.is_featured = 1');
  }
  if (query.q) {
    where.push('(LOWER(a.title) LIKE ? OR LOWER(a.description) LIKE ?)');
    const term = `%${query.q.toLowerCase()}%`;
    bindings.push(term, term);
  }

  const whereClause = `WHERE ${where.join(' AND ')}`;
  const offset = (query.page - 1) * query.limit;

  const [countRes, rowsRes] = await Promise.all([
    c.env.DB.prepare(`SELECT COUNT(*) AS total FROM ads a ${whereClause}`)
      .bind(...bindings)
      .first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT a.*, u.name AS author_name
       FROM ads a
       JOIN users u ON u.id = a.user_id
       ${whereClause}
       ORDER BY a.is_featured DESC, a.created_at DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(...bindings, query.limit, offset)
      .all<AdRow>(),
  ]);

  const items = (rowsRes.results ?? []).map((r) => mapAdRowToDTO(r));
  const payload = {
    items,
    pagination: {
      page: query.page,
      limit: query.limit,
      total: Number(countRes?.total ?? 0),
    },
  };

  const ttl = query.featured ? FEATURED_LIST_TTL_SECONDS : CATALOG_LIST_TTL_SECONDS;
  await setCachedJson(c.env.CATALOG_KV, cacheKey, payload, ttl);

  const latency = Date.now() - start;
  for (const item of items.slice(0, 10)) {
    trackAdMetric(c.env, {
      adId: item.id,
      eventType: 'impression',
      district: item.district,
      latencyMs: latency,
    });
  }

  c.header('X-Cache', 'MISS');
  c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
  return c.json({ ...payload, cache: 'MISS' });
});

/**
 * GET /api/ads/mine — Avisos propios del usuario (directo desde D1, sin caché KV para ver estados pending/paused).
 */
adsRoutes.get('/mine', requireAuth, async (c) => {
  const user = c.get('user')!;
  const rows = await c.env.DB.prepare(
    `SELECT a.*, u.name AS author_name
     FROM ads a
     JOIN users u ON u.id = a.user_id
     WHERE a.user_id = ?
     ORDER BY a.created_at DESC`,
  )
    .bind(user.id)
    .all<AdRow>();

  return c.json({ items: (rows.results ?? []).map((r) => mapAdRowToDTO(r)) });
});

/**
 * GET /api/ads/:id — Detalle de anuncio con caché en KV para anuncios activos + registro de vista.
 */
adsRoutes.get('/:id', optionalAuth, async (c) => {
  const adId = c.req.param('id');
  const user = c.get('user');
  const detailKey = `ad:detail:${adId}`;

  const cached = await getCachedJson<AdDTO>(c.env.CATALOG_KV, detailKey);
  if (cached && cached.status === 'active') {
    c.header('X-Cache', 'HIT');
    trackAdMetric(c.env, { adId: cached.id, eventType: 'click', district: cached.district });
    return c.json({ ad: cached, cache: 'HIT' });
  }

  const row = await c.env.DB.prepare(
    `SELECT a.*, u.name AS author_name
     FROM ads a
     JOIN users u ON u.id = a.user_id
     WHERE a.id = ?`,
  )
    .bind(adId)
    .first<AdRow>();

  if (!row) {
    return c.json({ error: 'Anuncio no encontrado' }, 404);
  }

  if (row.status !== 'active' && (!user || (user.id !== row.user_id && user.role !== 'admin'))) {
    return c.json({ error: 'Anuncio no disponible públicamente' }, 404);
  }

  const ad = mapAdRowToDTO(row);
  if (ad.status === 'active') {
    await setCachedJson(c.env.CATALOG_KV, detailKey, ad, AD_DETAIL_TTL_SECONDS);
    trackAdMetric(c.env, { adId: ad.id, eventType: 'click', district: ad.district });
  }

  c.header('X-Cache', 'MISS');
  return c.json({ ad, cache: 'MISS' });
});

/**
 * GET /api/ads/:id/matches — Coincidencias semánticas encontradas para un anuncio (RF-05).
 */
adsRoutes.get('/:id/matches', optionalAuth, async (c) => {
  const adId = c.req.param('id');
  const rows = await c.env.DB.prepare(
    `SELECT m.id AS match_id, m.score, m.notified, m.created_at AS match_created_at,
            a.*, u.name AS author_name
     FROM ad_matches m
     JOIN ads a ON a.id = m.matched_ad_id
     JOIN users u ON u.id = a.user_id
     WHERE m.source_ad_id = ? AND a.status = 'active'
     ORDER BY m.score DESC
     LIMIT 10`,
  )
    .bind(adId)
    .all<AdRow & { match_id: string; score: number; notified: number; match_created_at: string }>();

  const matches = (rows.results ?? []).map((r) => ({
    id: r.match_id,
    sourceAdId: adId,
    matchedAdId: r.id,
    score: Number(r.score),
    notified: r.notified === 1,
    createdAt: r.match_created_at,
    matchedAd: mapAdRowToDTO(r, Number(r.score)),
  }));

  return c.json({ matches });
});

/**
 * POST /api/ads — Publicación bidireccional no bloqueante (RF-02, RF-03, CP-02, HU-01).
 * Acepta `multipart/form-data` (con hasta 5 fotos para R2) o `application/json`.
 * Guarda `pending` en D1, sube fotos a R2 y encola moderación/vectorización en `AD_EVENTS_QUEUE`.
 */
adsRoutes.post('/', requireAuth, async (c) => {
  const user = c.get('user')!;
  const contentType = c.req.header('Content-Type') ?? '';

  let rawFields: Record<string, unknown> = {};
  const imageFiles: UploadedFile[] = [];

  if (contentType.includes('multipart/form-data')) {
    const formData = await c.req.formData();
    rawFields = {
      type: formData.get('type'),
      title: formData.get('title'),
      description: formData.get('description'),
      category: formData.get('category'),
      district: formData.get('district'),
      pricePen: formData.get('pricePen'),
      turnstileToken: formData.get('turnstileToken') ?? undefined,
    };

    const entries: unknown[] = formData.getAll('images');
    for (const entry of entries) {
      if (isUploadedFile(entry) && entry.size > 0) {
        imageFiles.push(entry);
      }
    }
  } else {
    const json = await c.req.json().catch(() => null);
    if (!json || typeof json !== 'object') {
      return c.json({ error: 'Cuerpo de solicitud inválido' }, 400);
    }
    rawFields = json as Record<string, unknown>;
  }

  const parsed = createAdSchema.safeParse(rawFields);
  if (!parsed.success) {
    return c.json({ error: 'Datos del anuncio inválidos', details: parsed.error.flatten() }, 400);
  }

  // Validación Turnstile cuando el token está presente o en producción
  if (parsed.data.turnstileToken || c.env.ENVIRONMENT === 'production') {
    const turnstile = await verifyTurnstileToken(
      parsed.data.turnstileToken,
      c.req.header('CF-Connecting-IP'),
      c.env,
    );
    if (!turnstile.success) {
      return c.json({ error: 'Validación Turnstile rechazada', code: 'TURNSTILE_FAILED' }, 403);
    }
  }

  // Validar límites multimedia (RF-03: máximo 5 imágenes, MIME permitido y <= 2 MB)
  if (imageFiles.length > MAX_AD_IMAGES) {
    return c.json({ error: `Máximo ${MAX_AD_IMAGES} imágenes permitidas por anuncio` }, 400);
  }

  for (const file of imageFiles) {
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])) {
      return c.json(
        { error: `Formato de imagen no soportado (${file.type}). Usa WebP, JPG o PNG.` },
        400,
      );
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return c.json(
        { error: `La imagen "${file.name}" excede el límite de 2 MB.` },
        400,
      );
    }
  }

  const adId = `ad-${crypto.randomUUID()}`;
  const mediaKeys: string[] = [];

  for (let i = 0; i < imageFiles.length; i++) {
    const file = imageFiles[i]!;
    const ext = getExtensionForMime(file.type);
    const key = `ads/${adId}/${i + 1}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const buffer = await file.arrayBuffer();

    await c.env.MEDIA_BUCKET.put(key, buffer, {
      httpMetadata: {
        contentType: file.type,
        cacheControl: 'public, max-age=31536000, immutable',
      },
      customMetadata: {
        adId,
        userId: user.id,
        district: parsed.data.district,
      },
    });
    mediaKeys.push(key);
  }

  await c.env.DB.prepare(
    `INSERT INTO ads (id, user_id, type, title, description, category, district, price_pen, status, is_featured, media_keys)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)`,
  )
    .bind(
      adId,
      user.id,
      parsed.data.type,
      parsed.data.title,
      parsed.data.description,
      parsed.data.category,
      parsed.data.district,
      parsed.data.pricePen,
      JSON.stringify(mediaKeys),
    )
    .run();

  const queuePayload: AdQueueEvent = {
    adId,
    userId: user.id,
    type: parsed.data.type,
    title: parsed.data.title,
    description: parsed.data.description,
    category: parsed.data.category,
    district: parsed.data.district,
    pricePen: parsed.data.pricePen,
  };

  await c.env.AD_EVENTS_QUEUE.send(queuePayload);

  const created = await c.env.DB.prepare(
    `SELECT a.*, u.name AS author_name
     FROM ads a
     JOIN users u ON u.id = a.user_id
     WHERE a.id = ?`,
  )
    .bind(adId)
    .first<AdRow>();

  return c.json(
    {
      ad: created ? mapAdRowToDTO(created) : null,
      queued: true,
      message: 'Anuncio recibido. En proceso de moderación IA y emparejamiento semántico.',
    },
    201,
  );
});

/**
 * PATCH /api/ads/:id — Editar o pausar/reactivar anuncio propio (RF-02) + invalidación selectiva KV.
 */
adsRoutes.patch('/:id', requireAuth, async (c) => {
  const user = c.get('user')!;
  const adId = c.req.param('id');

  const existing = await c.env.DB.prepare('SELECT * FROM ads WHERE id = ?')
    .bind(adId)
    .first<AdRow>();

  if (!existing) {
    return c.json({ error: 'Anuncio no encontrado' }, 404);
  }
  if (existing.user_id !== user.id && user.role !== 'admin') {
    return c.json({ error: 'No tienes permiso para modificar este anuncio' }, 403);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = updateAdSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Datos de actualización inválidos', details: parsed.error.flatten() }, 400);
  }

  const data = parsed.data;
  const nextTitle = data.title ?? existing.title;
  const nextDescription = data.description ?? existing.description;
  const nextCategory = data.category ?? existing.category;
  const nextDistrict = data.district ?? existing.district;
  const nextPrice = data.pricePen ?? existing.price_pen;
  const nextStatus =
    data.status && (existing.status === 'active' || existing.status === 'paused')
      ? data.status
      : existing.status;

  await c.env.DB.prepare(
    `UPDATE ads
     SET title = ?, description = ?, category = ?, district = ?, price_pen = ?, status = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  )
    .bind(nextTitle, nextDescription, nextCategory, nextDistrict, nextPrice, nextStatus, adId)
    .run();

  await invalidateCatalogCache(c.env, adId);

  const updated = await c.env.DB.prepare(
    `SELECT a.*, u.name AS author_name
     FROM ads a
     JOIN users u ON u.id = a.user_id
     WHERE a.id = ?`,
  )
    .bind(adId)
    .first<AdRow>();

  return c.json({ ad: updated ? mapAdRowToDTO(updated) : null });
});

/**
 * POST /api/ads/:id/pause — Atajo para pausar un anuncio activo.
 */
adsRoutes.post('/:id/pause', requireAuth, async (c) => {
  const user = c.get('user')!;
  const adId = c.req.param('id');

  const existing = await c.env.DB.prepare('SELECT user_id, status FROM ads WHERE id = ?')
    .bind(adId)
    .first<{ user_id: string; status: string }>();

  if (!existing) return c.json({ error: 'Anuncio no encontrado' }, 404);
  if (existing.user_id !== user.id && user.role !== 'admin') {
    return c.json({ error: 'No autorizado' }, 403);
  }

  const nextStatus = existing.status === 'paused' ? 'active' : 'paused';
  if (existing.status !== 'active' && existing.status !== 'paused') {
    return c.json({ error: 'Este aviso no admite cambios de disponibilidad.' }, 409);
  }
  await c.env.DB.prepare(
    'UPDATE ads SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
  )
    .bind(nextStatus, adId)
    .run();

  await invalidateCatalogCache(c.env, adId);
  return c.json({ id: adId, status: nextStatus });
});

/**
 * Ruta de lectura multimedia desde R2 con zero egress y encabezados de caché inmutable (RF-03, RNF-01).
 */
export const mediaRoutes = new Hono<AppEnv>();

mediaRoutes.get('/*', async (c) => {
  const rawKey = decodeURIComponent(c.req.path.replace(/^\/api\/media\//, ''));
  if (!rawKey || rawKey.includes('..')) {
    return c.json({ error: 'Clave multimedia inválida' }, 400);
  }

  const object = await c.env.MEDIA_BUCKET.get(rawKey);
  if (!object) {
    return c.json({ error: 'Imagen no encontrada en R2' }, 404);
  }

  const etag = object.httpEtag;
  if (c.req.header('If-None-Match') === etag) {
    return c.body(null, 304);
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('ETag', etag);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');

  return new Response(object.body, { headers });
});
