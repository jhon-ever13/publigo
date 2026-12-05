import { Hono } from 'hono';
import type { ChatThreadDTO } from '@anunciaedge/shared';
import type { AppEnv, AuthUser, Bindings } from '../env.js';
import { requireAuth } from '../middleware/auth.js';
import { trackAdMetric } from '../services/metrics.js';

export const chatRoutes = new Hono<AppEnv>();

interface ChatThreadRow {
  id: string;
  ad_id: string;
  ad_title: string;
  ad_district: string;
  ad_price_pen: number;
  owner_id: string;
  owner_name: string;
  buyer_id: string;
  buyer_name: string;
  last_message_at: string;
}

/**
 * Resuelve la clave de sala de Durable Object:
 * - Si se especifica `peer` (flujo 1-a-1 privado): solo el dueño del aviso, ese `peer` o un admin pueden acceder,
 *   usando una sala aislada `ad:{adId}:u:{peer}` y registrando el hilo en `chat_threads`.
 * - Sin `peer` (compatibilidad con flujos legados): sala `ad:{adId}`.
 */
async function resolveChatRoom(
  env: Bindings,
  user: AuthUser,
  adId: string,
  peerParam?: string | null,
): Promise<
  | { ok: true; roomKey: string; district: string; buyerId?: string; ownerId: string }
  | { ok: false; status: 403 | 404; error: string }
> {
  const ad = await env.DB.prepare(
    `SELECT a.id, a.user_id, a.district,
            EXISTS (SELECT 1 FROM public_ads p WHERE p.id = a.id) AS is_public
     FROM ads a
     WHERE a.id = ?`,
  )
    .bind(adId)
    .first<{ id: string; user_id: string; district: string; is_public: number }>();

  if (!ad) {
    return { ok: false, status: 404, error: 'Anuncio no encontrado para abrir chat' };
  }

  const peer = peerParam?.trim();
  if (peer) {
    const isOwner = user.id === ad.user_id;
    const isPeer = user.id === peer;
    const isAdmin = user.role === 'admin';
    if (!isOwner && !isPeer && !isAdmin) {
      return { ok: false, status: 403, error: 'Esta conversación privada pertenece a otros participantes.' };
    }
    if (!ad.is_public && !isOwner && !isAdmin) {
      const existingThread = await env.DB.prepare(
        'SELECT id FROM chat_threads WHERE ad_id = ? AND buyer_id = ?',
      )
        .bind(adId, peer)
        .first<{ id: string }>();
      if (!existingThread) {
        return { ok: false, status: 404, error: 'Anuncio no disponible para iniciar chat' };
      }
    }

    const roomKey = `ad:${adId}:u:${peer}`;
    if (peer !== ad.user_id) {
      const threadId = `thr-${crypto.randomUUID()}`;
      await env.DB.prepare(
        `INSERT INTO chat_threads (id, ad_id, owner_id, buyer_id, room_key, last_message_at)
         VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(ad_id, buyer_id) DO UPDATE SET last_message_at = CURRENT_TIMESTAMP`,
      )
        .bind(threadId, adId, ad.user_id, peer, roomKey)
        .run();
    }

    return { ok: true, roomKey, district: ad.district, buyerId: peer, ownerId: ad.user_id };
  }

  // Modo compatible por anuncio (CP-05)
  if (!ad.is_public && user.id !== ad.user_id && user.role !== 'admin') {
    return { ok: false, status: 404, error: 'Anuncio no encontrado para abrir chat' };
  }

  return { ok: true, roomKey: `ad:${adId}`, district: ad.district, ownerId: ad.user_id };
}

/**
 * GET /api/chat/threads — Bandeja "Mis chats" con conversaciones privadas 1-a-1 del usuario.
 */
chatRoutes.get('/chat/threads', requireAuth, async (c) => {
  const user = c.get('user')!;
  c.header('Cache-Control', 'private, no-store');

  const rows = await c.env.DB.prepare(
    `SELECT t.id, t.ad_id, a.title AS ad_title, a.district AS ad_district, a.price_pen AS ad_price_pen,
            t.owner_id, o.name AS owner_name, t.buyer_id, b.name AS buyer_name, t.last_message_at
     FROM chat_threads t
     JOIN ads a ON a.id = t.ad_id
     JOIN users o ON o.id = t.owner_id
     JOIN users b ON b.id = t.buyer_id
     WHERE t.owner_id = ? OR t.buyer_id = ?
     ORDER BY t.last_message_at DESC
     LIMIT 50`,
  )
    .bind(user.id, user.id)
    .all<ChatThreadRow>();

  const threads: ChatThreadDTO[] = (rows.results ?? []).map((r) => {
    const isOwner = r.owner_id === user.id;
    return {
      id: r.id,
      adId: r.ad_id,
      adTitle: r.ad_title,
      adDistrict: r.ad_district,
      adPricePen: Number(r.ad_price_pen),
      ownerId: r.owner_id,
      ownerName: r.owner_name,
      buyerId: r.buyer_id,
      buyerName: r.buyer_name,
      peerId: isOwner ? r.buyer_id : r.owner_id,
      peerName: isOwner ? r.buyer_name : r.owner_name,
      lastMessageAt: r.last_message_at,
    };
  });

  return c.json({ threads });
});

/**
 * GET (WSS) /api/chat/:adId/ws — Upgrade WebSocket a sala hibernable `AdChatRoom` (1-a-1 con `?peer=` o legado).
 */
chatRoutes.get('/chat/:adId/ws', requireAuth, async (c) => {
  const adId = c.req.param('adId');
  const user = c.get('user')!;
  const resolved = await resolveChatRoom(c.env, user, adId, c.req.query('peer'));

  if (!resolved.ok) {
    return c.json({ error: resolved.error }, resolved.status);
  }

  trackAdMetric(c.env, { adId, eventType: 'contact', district: resolved.district });

  const roomId = c.env.CHAT_ROOM.idFromName(resolved.roomKey);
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
  const resolved = await resolveChatRoom(c.env, user, adId, c.req.query('peer'));

  if (!resolved.ok) {
    return c.json({ error: resolved.error }, resolved.status);
  }

  c.header('Cache-Control', 'private, no-store');
  const roomId = c.env.CHAT_ROOM.idFromName(resolved.roomKey);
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
