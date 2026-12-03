import { Hono } from 'hono';
import { semanticSearchQuerySchema } from '@anunciaedge/shared';
import type { AppEnv } from '../env.js';
import { mapAdRowToDTO, type AdRow } from './ads.js';
import { querySemanticAds } from '../services/vectors.js';
import { trackPlatformMetric } from '../services/metrics.js';

export const searchRoutes = new Hono<AppEnv>();

/**
 * GET /api/search/semantic — Búsqueda híbrida en lenguaje natural + filtros de Ayacucho (RF-06, CP-04).
 * Vectorize propone candidatos y D1 decide qué avisos puede devolver la API.
 */
searchRoutes.get('/semantic', async (c) => {
  c.header('Cache-Control', 'no-store');
  c.header('X-Cache', 'MISS');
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
    cacheQueryEmbedding: true,
  });

  if (hits.length === 0) {
    return c.json({ query: q, items: [], cache: 'MISS' });
  }

  const scoreMap = new Map(hits.map((h) => [h.id, h.score]));
  const placeholders = hits.map(() => '?').join(', ');

  const rows = await c.env.DB.prepare(
    `SELECT a.*, u.name AS author_name
     FROM public_ads a
     JOIN users u ON u.id = a.user_id
     WHERE a.id IN (${placeholders})
       AND a.district = COALESCE(?, a.district) AND a.category = COALESCE(?, a.category)
       AND a.type = COALESCE(?, a.type)`,
  )
    .bind(...hits.map((h) => h.id), district ?? null, category ?? null, type ?? null)
    .all<AdRow>();

  const items = (rows.results ?? [])
    .map((r) => mapAdRowToDTO(r, scoreMap.get(r.id) ?? 0))
    .sort((a, b) => (b.similarityScore ?? 0) - (a.similarityScore ?? 0));

  return c.json({ query: q, items, cache: 'MISS' });
});
