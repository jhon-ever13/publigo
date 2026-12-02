import { Hono } from 'hono';
import { semanticSearchQuerySchema, type AdDTO } from '@anunciaedge/shared';
import type { AppEnv } from '../env.js';
import { mapAdRowToDTO, type AdRow } from './ads.js';
import { querySemanticAds } from '../services/vectors.js';
import {
  SEARCH_CACHE_TTL_SECONDS,
  getCachedJson,
  getCatalogVersion,
  setCachedJson,
} from '../services/cache.js';
import { trackPlatformMetric } from '../services/metrics.js';

export const searchRoutes = new Hono<AppEnv>();

/**
 * GET /api/search/semantic — Búsqueda híbrida en lenguaje natural + filtros de Ayacucho (RF-06, CP-04).
 * Combina caché KV para consultas repetidas, Vectorize/Workers AI y enriquecimiento desde D1.
 */
searchRoutes.get('/semantic', async (c) => {
  const parsed = semanticSearchQuerySchema.safeParse({
    q: c.req.query('q'),
    type: c.req.query('type'),
    district: c.req.query('district'),
    category: c.req.query('category'),
    limit: c.req.query('limit'),
  });

  if (!parsed.success) {
    return c.json({ error: 'Consulta semántica inválida', details: parsed.error.flatten() }, 400);
  }

  const { q, type, district, category, limit } = parsed.data;
  const ver = await getCatalogVersion(c.env.CATALOG_KV);
  const cacheKey = `search:v=${ver}:q=${encodeURIComponent(q.toLowerCase())}:t=${type ?? 'all'}:d=${district ?? 'all'}:c=${category ?? 'all'}:l=${limit}`;

  const cached = await getCachedJson<{ items: AdDTO[]; query: string }>(
    c.env.CATALOG_KV,
    cacheKey,
  );
  if (cached) {
    c.header('X-Cache', 'HIT');
    return c.json({ ...cached, cache: 'HIT' });
  }

  trackPlatformMetric(c.env, {
    eventType: 'semantic_search',
    route: '/api/search/semantic',
    district: district ?? 'all',
  });

  const hits = await querySemanticAds(c.env, {
    text: q,
    targetType: type,
    district,
    category,
    minScore: 0.25,
    topK: limit,
  });

  if (hits.length === 0) {
    return c.json({ query: q, items: [], cache: 'MISS' });
  }

  const scoreMap = new Map(hits.map((h) => [h.id, h.score]));
  const placeholders = hits.map(() => '?').join(', ');

  const rows = await c.env.DB.prepare(
    `SELECT a.*, u.name AS author_name
     FROM ads a
     JOIN users u ON u.id = a.user_id
     WHERE a.id IN (${placeholders}) AND a.status = 'active'`,
  )
    .bind(...hits.map((h) => h.id))
    .all<AdRow>();

  const items = (rows.results ?? [])
    .map((r) => mapAdRowToDTO(r, scoreMap.get(r.id) ?? 0))
    .sort((a, b) => (b.similarityScore ?? 0) - (a.similarityScore ?? 0));

  const payload = { query: q, items };
  await setCachedJson(c.env.CATALOG_KV, cacheKey, payload, SEARCH_CACHE_TTL_SECONDS);

  c.header('X-Cache', 'MISS');
  return c.json({ ...payload, cache: 'MISS' });
});
