import { Hono, type Context } from 'hono';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  DEFAULT_AD_DURATION_DAYS,
  MAX_AD_IMAGES,
  MAX_IMAGE_BYTES,
  createAdSchema,
  createReportSchema,
  extractCoordsFromMapsUrl,
  renewAdSchema,
  listAdsQuerySchema,
  updateAdSchema,
  type AdDTO,
  type AdQueueEvent,
  type AdStatus,
  type AdType,
  type AyacuchoDistrict,
  type MatchAlertDTO,
} from '@anunciaedge/shared';
import type { AppEnv, Bindings } from '../env.js';
import { effectiveAdStatus, queueEventFromRow } from '../services/adLifecycle.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { verifyTurnstileToken } from '../middleware/turnstile.js';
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
  starts_at: string;
  expires_at: string;
  moderation_status: AdDTO['moderationStatus'];
  revision: number;
  rejection_reason?: string;
  is_featured: number;
  closed_by_owner?: number;
  sold?: number;
  location_reference?: string;
  location_lat?: number | null;
  location_lng?: number | null;
  maps_url?: string;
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
    status: effectiveAdStatus(row),
    startsAt: row.starts_at,
    expiresAt: row.expires_at,
    moderationStatus: row.moderation_status,
    ...(row.rejection_reason ? { rejectionReason: row.rejection_reason } : {}),
    isFeatured: row.is_featured === 1,
    closedByOwner: row.closed_by_owner === 1,
    sold: row.sold === 1,
    ...(row.location_reference ? { locationReference: row.location_reference } : {}),
    ...(row.location_lat !== undefined && row.location_lat !== null ? { locationLat: Number(row.location_lat) } : {}),
    ...(row.location_lng !== undefined && row.location_lng !== null ? { locationLng: Number(row.location_lng) } : {}),
    ...(row.maps_url ? { mapsUrl: row.maps_url } : {}),
    mediaKeys,
    mediaUrls: mediaKeys.map((k) => `/api/media/${encodeURIComponent(k)}?v=2`),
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

function publicationWindow(data: { startsAt?: string; expiresAt?: string; durationDays?: number }, now: number) {
  const start = data.startsAt ? Date.parse(data.startsAt) : now;
  const end = data.expiresAt ? Date.parse(data.expiresAt)
    : start + (data.durationDays ?? DEFAULT_AD_DURATION_DAYS) * 86_400_000;
  // Canonical four-digit UTC years are sortable in the D1 indexes.
  if (end <= start || end <= now || end >= Date.UTC(10000, 0, 1) || new Date(start).getUTCFullYear() < 0) return null;
  return { startsAt: new Date(start).toISOString(), expiresAt: new Date(end).toISOString() };
}

async function enqueueReview(env: Bindings, event: AdQueueEvent): Promise<boolean> {
  try {
    await env.AD_EVENTS_QUEUE.send(event);
    return true;
  } catch {
    // D1 keeps the pending revision. The scheduled handler retries delivery.
    console.error('Revisión pendiente de reenvío', event.adId, event.revision);
    return false;
  }
}

async function notifyAdminsOfPublication(
  env: Bindings,
  payload: {
    adId: string;
    type: AdType;
    title: string;
    district: AyacuchoDistrict;
    pricePen: number;
    authorName: string;
    requiresApproval: boolean;
  },
): Promise<void> {
  try {
    const admins = await env.DB.prepare(
      `SELECT id FROM users WHERE role = 'admin' AND (status IS NULL OR status = 'active')`,
    ).all<{ id: string }>();

    const alert: MatchAlertDTO = {
      id: `adm-${payload.adId}-${Date.now()}`,
      type: payload.requiresApproval ? 'admin_pending_offer' : 'admin_new_ad',
      sourceAdId: payload.adId,
      matchedAdId: payload.adId,
      matchedTitle: payload.title,
      matchedType: payload.type,
      district: payload.district,
      pricePen: payload.pricePen,
      score: 1,
      authorName: payload.authorName,
      message: payload.requiresApproval
        ? 'Nueva oferta pendiente de aprobación'
        : 'Nuevo aviso publicado en PubliGo',
      createdAt: new Date().toISOString(),
    };

    for (const admin of admins.results ?? []) {
      try {
        const stub = env.ALERT_HUB.get(env.ALERT_HUB.idFromName(`user:${admin.id}`));
        await stub.fetch('https://alerts.internal/notify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(alert),
        });
      } catch {
        // Ignorar errores individuales de entrega al Durable Object
      }
    }
  } catch {
    // No bloquear la publicación si falla la notificación al admin
  }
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
 * El catálogo consulta D1 en cada lectura, incluso entre ejecuciones del cron.
 */
adsRoutes.get('/', async (c) => {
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
  const where: string[] = [];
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

  const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const offset = (query.page - 1) * query.limit;

  const [countRes, rowsRes] = await c.env.DB.batch<AdRow & { total: number }>([
    c.env.DB.prepare(`SELECT COUNT(*) AS total FROM public_ads a ${whereClause}`).bind(...bindings),
    c.env.DB.prepare(
      `SELECT a.*, u.name AS author_name
       FROM public_ads a
       JOIN users u ON u.id = a.user_id
       ${whereClause}
       ORDER BY a.is_featured DESC, a.created_at DESC, a.id
       LIMIT ? OFFSET ?`,
    )
      .bind(...bindings, query.limit, offset),
  ]);

  const items = (rowsRes.results ?? []).map((r) => mapAdRowToDTO(r));
  const payload = {
    items,
    pagination: {
      page: query.page,
      limit: query.limit,
      total: Number(countRes.results[0]?.total ?? 0),
    },
  };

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
  c.header('Cache-Control', 'no-store');
  return c.json({ ...payload, cache: 'MISS' });
});

/**
 * GET /api/ads/mine — Avisos propios del usuario (directo desde D1, sin caché KV para ver estados pending/paused).
 */
adsRoutes.get('/mine', requireAuth, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const user = c.get('user')!;
  const rows = await c.env.DB.prepare(
    `SELECT a.*, u.name AS author_name,
       CASE WHEN a.moderation_status='rejected' THEN (
         SELECT m.reason FROM moderation_logs m WHERE m.ad_id=a.id AND m.revision=a.revision
           AND m.verdict!='approved' ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1
       ) END AS rejection_reason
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
 * El propietario y el administrador pueden consultar también las publicaciones archivadas.
 */
adsRoutes.get('/:id', optionalAuth, async (c) => {
  const adId = c.req.param('id');
  const user = c.get('user');
  c.header('Cache-Control', 'private, no-store');
  const row = await c.env.DB.prepare(
    `SELECT a.*, u.name AS author_name, p.id IS NOT NULL AS is_public
     FROM ads a
     JOIN users u ON u.id = a.user_id
     LEFT JOIN public_ads p ON p.id = a.id
     WHERE a.id = ? AND (p.id IS NOT NULL OR a.user_id = ? OR ? = 'admin')`,
  )
    .bind(adId, user?.id ?? null, user?.role ?? null)
    .first<AdRow & { is_public: number }>();

  if (!row) {
    return c.json({ error: 'Anuncio no encontrado' }, 404);
  }

  const ad = mapAdRowToDTO(row);
  if (row.is_public) {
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
  const user = c.get('user');
  c.header('Cache-Control', 'private, no-store');
  const rows = await c.env.DB.prepare(
    `SELECT m.id AS match_id, m.score, m.notified, m.created_at AS match_created_at,
            a.*, u.name AS author_name
     FROM ad_matches m
     JOIN public_ads a ON a.id = m.matched_ad_id
     JOIN ads source ON source.id = m.source_ad_id
     JOIN users u ON u.id = a.user_id
     WHERE m.source_ad_id = ?
       AND (source.user_id = ? OR ? = 'admin' OR source.id IN (SELECT id FROM public_ads WHERE id = ?))
     ORDER BY m.score DESC
     LIMIT 10`,
  )
    .bind(adId, user?.id ?? null, user?.role ?? null, adId)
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
      startsAt: formData.get('startsAt') ?? undefined,
      expiresAt: formData.get('expiresAt') ?? undefined,
      durationDays: formData.get('durationDays') ?? undefined,
      locationReference: formData.get('locationReference') ?? undefined,
      locationLat: formData.get('locationLat') ?? undefined,
      locationLng: formData.get('locationLng') ?? undefined,
      mapsUrl: formData.get('mapsUrl') ?? undefined,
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
  const window = publicationWindow(parsed.data, Date.now());
  if (!window) return c.json({ error: 'El fin debe ser posterior al inicio y a la hora actual.' }, 400);

  // Validación Turnstile cuando el token está presente o en producción
  if (parsed.data.turnstileToken || c.env.ENVIRONMENT === 'production' || c.env.ENVIRONMENT === 'staging') {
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
        cacheControl: 'private, no-store',
      },
      customMetadata: {
        adId,
        userId: user.id,
        district: parsed.data.district,
      },
    });
    mediaKeys.push(key);
  }

  const extractedCoords =
    parsed.data.locationLat === undefined && parsed.data.mapsUrl
      ? extractCoordsFromMapsUrl(parsed.data.mapsUrl)
      : null;
  const locationReference = parsed.data.locationReference ?? '';
  const locationLat = parsed.data.locationLat ?? extractedCoords?.lat ?? null;
  const locationLng = parsed.data.locationLng ?? extractedCoords?.lng ?? null;
  const mapsUrl = parsed.data.mapsUrl ?? '';

  const requiresAdminApproval = parsed.data.type === 'offer';
  const nowIso = new Date().toISOString();
  const initialModeration = requiresAdminApproval ? 'pending' : 'approved';
  const initialStatus: AdStatus = requiresAdminApproval
    ? 'pending'
    : window.startsAt <= nowIso
      ? 'active'
      : 'pending';

  await c.env.DB.prepare(
    `INSERT INTO ads (id, user_id, type, title, description, category, district, price_pen, status, is_featured,
                      media_keys, starts_at, expires_at, moderation_status,
                      location_reference, location_lat, location_lng, maps_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      initialStatus,
      JSON.stringify(mediaKeys),
      window.startsAt,
      window.expiresAt,
      initialModeration,
      locationReference,
      locationLat,
      locationLng,
      mapsUrl,
    )
    .run();

  const queuePayload: AdQueueEvent = {
    adId,
    revision: 1,
    userId: user.id,
    type: parsed.data.type,
    title: parsed.data.title,
    description: parsed.data.description,
    category: parsed.data.category,
    district: parsed.data.district,
    pricePen: parsed.data.pricePen,
  };

  const queued = await enqueueReview(c.env, queuePayload);

  await notifyAdminsOfPublication(c.env, {
    adId,
    type: parsed.data.type,
    title: parsed.data.title,
    district: parsed.data.district,
    pricePen: parsed.data.pricePen,
    authorName: user.name,
    requiresApproval: requiresAdminApproval,
  });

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
      queued,
      message: requiresAdminApproval
        ? 'Oferta recibida. Quedó pendiente de aprobación por el administrador.'
        : '¡Tu aviso ya está publicado y visible en PubliGo!',
    },
    201,
  );
});

async function managedAd(c: Context<AppEnv>, id: string) {
  c.header('Cache-Control', 'private, no-store');
  const user = c.get('user')!;
  const row = await c.env.DB.prepare(
    'SELECT a.*, u.name AS author_name FROM ads a JOIN users u ON u.id=a.user_id WHERE a.id=?',
  ).bind(id).first<AdRow>();
  if (!row) return c.json({ error: 'Anuncio no encontrado' }, 404);
  if (row.user_id !== user.id && user.role !== 'admin') {
    return c.json({ error: 'No tienes permiso para administrar este anuncio.' }, 403);
  }
  return row;
}

async function changeAd(c: Context<AppEnv>, id: string, toggle = false) {
  const row = await managedAd(c, id);
  if (row instanceof Response) return row;
  const body = toggle
    ? { status: row.status === 'paused' ? 'active' : 'paused' }
    : await c.req.json().catch(() => null);
  const parsed = updateAdSchema.safeParse(body);
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    return c.json({ error: 'Datos de actualización inválidos.' }, 400);
  }
  const data = parsed.data;
  const title = data.title ?? row.title;
  const description = data.description ?? row.description;
  const category = data.category ?? row.category;
  const district = data.district ?? row.district;
  const price = data.pricePen ?? row.price_pen;
  const locationReference = data.locationReference !== undefined ? data.locationReference : (row.location_reference ?? '');
  const mapsUrl = data.mapsUrl !== undefined ? data.mapsUrl : (row.maps_url ?? '');
  const extractedCoords =
    data.locationLat === undefined && data.mapsUrl ? extractCoordsFromMapsUrl(data.mapsUrl) : null;
  const locationLat =
    data.locationLat !== undefined
      ? data.locationLat
      : extractedCoords?.lat ?? (row.location_lat ?? null);
  const locationLng =
    data.locationLng !== undefined
      ? data.locationLng
      : extractedCoords?.lng ?? (row.location_lng ?? null);
  const edited = title !== row.title || description !== row.description || category !== row.category ||
    district !== row.district || price !== row.price_pen ||
    locationReference !== (row.location_reference ?? '') || mapsUrl !== (row.maps_url ?? '');
  if (data.status && row.moderation_status === 'rejected') {
    return c.json({ error: 'Edita el aviso rechazado para solicitar una nueva revisión.' }, 409);
  }
  const moderation = edited && row.type === 'offer' ? 'pending' : row.moderation_status;
  const paused = data.status ? data.status === 'paused' : row.status === 'paused';
  const now = new Date().toISOString();
  let status = row.status;
  if (edited || data.status) {
    status = paused ? 'paused' : moderation === 'approved' && row.starts_at <= now ? 'active' : 'pending';
  }

  const updated = await c.env.DB.prepare(
    `UPDATE ads SET title=?, description=?, category=?, district=?, price_pen=?, status=?, moderation_status=?,
                    location_reference=?, location_lat=?, location_lng=?, maps_url=?,
                    revision=revision+?, updated_at=CURRENT_TIMESTAMP
     WHERE id=? AND revision=? AND status=? AND moderation_status=? AND expires_at=?
       AND closed_by_owner=0 AND status != 'expired' AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
     RETURNING *`,
  ).bind(title, description, category, district, price, status, moderation,
    locationReference, locationLat, locationLng, mapsUrl,
    Number(edited),
    id, row.revision, row.status, row.moderation_status, row.expires_at).first<AdRow>();
  if (!updated) return c.json({ error: 'El aviso cambió o venció. Actualiza tus publicaciones.' }, 409);
  if (edited) await enqueueReview(c.env, queueEventFromRow(updated));
  const ad = mapAdRowToDTO({ ...updated, author_name: row.author_name });
  return c.json(toggle ? { id, status: ad.status } : { ad });
}

adsRoutes.patch('/:id', requireAuth, (c) => changeAd(c, c.req.param('id')));
adsRoutes.post('/:id/pause', requireAuth, (c) => changeAd(c, c.req.param('id'), true));

adsRoutes.post('/:id/renew', requireAuth, async (c) => {
  const row = await managedAd(c, c.req.param('id'));
  if (row instanceof Response) return row;
  const parsed = renewAdSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Revisa el vencimiento anterior y la duración.' }, 400);
  const window = publicationWindow({ durationDays: parsed.data.durationDays }, Date.now());
  if (!window) return c.json({ error: 'Duración fuera del intervalo de fechas admitido.' }, 400);
  const expected = new Date(parsed.data.expectedExpiresAt).toISOString();
  const eligible = `id=? AND expires_at=? AND expires_at <= ? AND moderation_status='approved'
                    AND closed_by_owner=0 AND status IN ('active','pending','paused','expired')`;
  // Record natural expiry even when renewal happens between cron runs.
  const [, renewal] = await c.env.DB.batch<AdRow>([
    c.env.DB.prepare(`UPDATE ads SET status='expired' WHERE ${eligible} AND status!='expired'`)
      .bind(row.id, expected, window.startsAt),
    c.env.DB.prepare(
      `UPDATE ads SET starts_at=?, expires_at=?, status='active', updated_at=CURRENT_TIMESTAMP
       WHERE ${eligible} RETURNING *`,
    ).bind(window.startsAt, window.expiresAt, row.id, expected, window.startsAt),
  ]);
  const updated = renewal?.results[0];
  if (!updated) return c.json({ error: 'Solo puedes renovar un aviso aprobado cuyo plazo haya vencido y que siga abierto.' }, 409);
  return c.json({ ad: mapAdRowToDTO({ ...updated, author_name: row.author_name }) });
});

adsRoutes.get('/:id/history', requireAuth, async (c) => {
  const row = await managedAd(c, c.req.param('id'));
  if (row instanceof Response) return row;
  const events = await c.env.DB.prepare(
    `SELECT id, event_type AS eventType, status, previous_status AS previousStatus,
            moderation_status AS moderationStatus, previous_moderation_status AS previousModerationStatus,
            starts_at AS startsAt, expires_at AS expiresAt, previous_starts_at AS previousStartsAt,
            previous_expires_at AS previousExpiresAt, created_at AS createdAt
     FROM ad_lifecycle_events WHERE ad_id=? ORDER BY id DESC`,
  ).bind(row.id).all();
  return c.json({ items: events.results });
});

/**
 * POST /api/ads/:id/report (y /api/listings/:id/report) — Registra una denuncia ciudadana real en D1.
 */
adsRoutes.post('/:id/report', requireAuth, async (c) => {
  const adId = c.req.param('id');
  const user = c.get('user')!;
  const body = await c.req.json().catch(() => null);
  const parsed = createReportSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Revisa el motivo y los detalles del reporte.', details: parsed.error.flatten() }, 400);
  }

  const ad = await c.env.DB.prepare('SELECT id, user_id FROM public_ads WHERE id = ?')
    .bind(adId)
    .first<{ id: string; user_id: string }>();
  if (!ad) {
    return c.json({ error: 'Este aviso no está disponible para reportar.' }, 404);
  }
  if (ad.user_id === user.id) {
    return c.json({ error: 'No puedes reportar tu propia publicación.' }, 400);
  }

  const existing = await c.env.DB.prepare(
    `SELECT id FROM ad_reports WHERE ad_id = ? AND reporter_id = ? AND status = 'open' LIMIT 1`,
  )
    .bind(adId, user.id)
    .first<{ id: string }>();
  if (existing) {
    return c.json({ error: 'Ya tienes un reporte abierto para este aviso. Moderación lo revisará pronto.' }, 409);
  }

  const reportId = `rep-${crypto.randomUUID()}`;
  await c.env.DB.prepare(
    `INSERT INTO ad_reports (id, ad_id, reporter_id, reason, details, status)
     VALUES (?, ?, ?, ?, ?, 'open')`,
  )
    .bind(reportId, adId, user.id, parsed.data.reason, parsed.data.details)
    .run();

  return c.json({ id: reportId, status: 'open', message: 'Reporte enviado a moderación.' }, 201);
});

/**
 * Las fotos heredan la visibilidad del anuncio y del usuario en cada lectura.
 */
export const mediaRoutes = new Hono<AppEnv>();

mediaRoutes.get('/*', optionalAuth, async (c) => {
  let rawKey: string;
  try {
    rawKey = decodeURIComponent(new URL(c.req.url).pathname.slice('/api/media/'.length));
  } catch {
    return c.json({ error: 'Clave multimedia inválida' }, 400);
  }
  const [, avatarUserId] = /^avatars\/([^/]+)\/[^/]+$/.exec(rawKey) ?? [];
  if (avatarUserId) {
    const validAvatar = await c.env.DB.prepare(
      'SELECT 1 FROM users WHERE id = ? AND avatar_key = ?',
    )
      .bind(avatarUserId, rawKey)
      .first();
    if (!validAvatar) return c.json({ error: 'Imagen no encontrada' }, 404);
    const avatarObj = await c.env.MEDIA_BUCKET.get(rawKey);
    if (!avatarObj) return c.json({ error: 'Imagen no encontrada en R2' }, 404);
    const etag = avatarObj.httpEtag;
    if (c.req.header('If-None-Match') === etag) return c.body(null, 304);
    const headers = new Headers();
    avatarObj.writeHttpMetadata(headers);
    headers.set('ETag', etag);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(avatarObj.body, { headers });
  }

  c.header('Cache-Control', 'private, no-store');
  const [, adId] = /^ads\/([^/]+)\/[^/]+$/.exec(rawKey) ?? [];
  if (!adId) return c.json({ error: 'Imagen no encontrada' }, 404);
  const user = c.get('user');
  const allowed = await c.env.DB.prepare(
    `SELECT 1 FROM ads a
     WHERE a.id = ? AND (a.user_id = ? OR ? = 'admin' OR EXISTS (SELECT 1 FROM public_ads p WHERE p.id = a.id))
       AND EXISTS (SELECT 1 FROM json_each(a.media_keys) WHERE value = ?)`,
  ).bind(adId, user?.id ?? null, user?.role ?? null, rawKey).first();
  if (!allowed) return c.json({ error: 'Imagen no encontrada' }, 404);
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
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Content-Type-Options', 'nosniff');

  return new Response(object.body, { headers });
});
