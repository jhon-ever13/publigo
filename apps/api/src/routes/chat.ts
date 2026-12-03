import { Hono } from 'hono';
import type { AppEnv } from '../env.js';
import { requireAuth } from '../middleware/auth.js';
import { trackAdMetric } from '../services/metrics.js';

export const chatRoutes = new Hono<AppEnv>();

/**
 * GET (WSS) /api/chat/:adId/ws — Upgrade WebSocket a la sala aislada `AdChatRoom` (RF-07, HU-02, CP-05).
 */
chatRoutes.get('/chat/:adId/ws', requireAuth, async (c) => {
  const adId = c.req.param('adId');
  const user = c.get('user')!;

  const ad = await c.env.DB.prepare('SELECT id, district FROM public_ads WHERE id = ?')
    .bind(adId)
    .first<{ id: string; district: string }>();

  if (!ad) {
    return c.json({ error: 'Anuncio no encontrado para abrir chat' }, 404);
  }

  trackAdMetric(c.env, { adId: ad.id, eventType: 'contact', district: ad.district });

  const roomId = c.env.CHAT_ROOM.idFromName(`ad:${adId}`);
  const stub = c.env.CHAT_ROOM.get(roomId);

  const headers = new Headers(c.req.raw.headers);
  headers.set('X-User-Id', user.id);
  headers.set('X-User-Name', user.name);
  headers.set('X-Ad-Id', adId);

  return stub.fetch(new Request('https://chat-room.internal/ws', { headers }));
});

/**
 * GET /api/chat/:adId/history — Historial persistido en el SQLite del Durable Object.
 */
chatRoutes.get('/chat/:adId/history', requireAuth, async (c) => {
  const adId = c.req.param('adId');
  const user = c.get('user')!;
  const allowed = await c.env.DB.prepare(
    `SELECT 1 FROM ads a WHERE a.id = ? AND
       (a.user_id = ? OR ? = 'admin' OR EXISTS (SELECT 1 FROM public_ads p WHERE p.id = a.id))`,
  ).bind(adId, user.id, user.role).first();
  if (!allowed) return c.json({ error: 'Anuncio no disponible' }, 404);
  c.header('Cache-Control', 'private, no-store');
  const roomId = c.env.CHAT_ROOM.idFromName(`ad:${adId}`);
  const stub = c.env.CHAT_ROOM.get(roomId);
  return stub.fetch('https://chat-room.internal/history');
});

/**
 * GET (WSS) /api/alerts/ws — Canal de alertas de coincidencias semánticas en vivo (RF-08).
 */
chatRoutes.get('/alerts/ws', requireAuth, async (c) => {
  const user = c.get('user')!;
  const hubId = c.env.ALERT_HUB.idFromName(`user:${user.id}`);
  const stub = c.env.ALERT_HUB.get(hubId);

  const headers = new Headers(c.req.raw.headers);
  headers.set('X-User-Id', user.id);

  return stub.fetch(new Request('https://alert-hub.internal/ws', { headers }));
});

/**
 * GET /api/alerts — Listado HTTP de alertas recientes del usuario.
 */
chatRoutes.get('/alerts', requireAuth, async (c) => {
  const user = c.get('user')!;
  const hubId = c.env.ALERT_HUB.idFromName(`user:${user.id}`);
  const stub = c.env.ALERT_HUB.get(hubId);
  return stub.fetch('https://alert-hub.internal/list');
});
