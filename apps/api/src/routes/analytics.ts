import { Hono } from 'hono';
import { analyticsEventSchema } from '@anunciaedge/shared';
import type { AppEnv } from '../env.js';
import { requireAuth } from '../middleware/auth.js';
import { queryAdAnalytics, trackAdMetric } from '../services/metrics.js';

export const analyticsRoutes = new Hono<AppEnv>();

/**
 * POST /api/analytics/event — Registra impresión, clic o contacto en Analytics Engine sin tocar D1 (HU-03, CP-07).
 */
analyticsRoutes.post('/event', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = analyticsEventSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Evento de analítica inválido', details: parsed.error.flatten() }, 400);
  }

  trackAdMetric(c.env, {
    adId: parsed.data.adId,
    eventType: parsed.data.eventType,
    district: parsed.data.district,
  });

  return c.json({ recorded: true }, 202);
});

/**
 * GET /api/analytics/:adId — Consulta impresiones, clics, contactos y CTR del anuncio (RF-10, HU-03).
 */
analyticsRoutes.get('/:adId', requireAuth, async (c) => {
  const user = c.get('user')!;
  const adId = c.req.param('adId');
  const days = Number(c.req.query('days') ?? 30);

  const ad = await c.env.DB.prepare('SELECT id, user_id FROM ads WHERE id = ?')
    .bind(adId)
    .first<{ id: string; user_id: string }>();

  if (!ad) {
    return c.json({ error: 'Anuncio no encontrado' }, 404);
  }
  if (ad.user_id !== user.id && user.role !== 'admin') {
    return c.json({ error: 'No autorizado para consultar las métricas de este anuncio' }, 403);
  }

  const metrics = await queryAdAnalytics(
    c.env,
    adId,
    Number.isFinite(days) && days > 0 ? days : 30,
  );
  return c.json({ metrics });
});
