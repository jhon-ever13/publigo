import { Hono } from 'hono';
import type { MarketOrder } from '@anunciaedge/shared';
import type { AppEnv } from '../env.js';
import { requireAuth } from '../middleware/auth.js';
import { invalidateCatalogCache } from '../services/cache.js';

export const orderRoutes = new Hono<AppEnv>();
orderRoutes.use('*', requireAuth);

orderRoutes.get('/pending-count', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM market_orders o JOIN ads a ON a.id=o.ad_id
     WHERE a.user_id=? AND o.status='pending'`
  ).bind(c.get('user')!.id).first<{ total: number }>();
  c.header('Cache-Control', 'private, no-store');
  return c.json({ total: row?.total ?? 0 });
});

orderRoutes.get('/', async (c) => {
  const id = c.get('user')!.id;
  const rows = await c.env.DB.prepare(
    `SELECT o.id, o.ad_id AS adId, a.title, a.user_id AS sellerId, s.name AS seller,
            b.name AS buyer, o.kind, o.method, o.details, o.delivery_note AS deliveryNote, o.amount_pen AS amountPen, o.status
     FROM market_orders o JOIN ads a ON a.id=o.ad_id
     JOIN users b ON b.id=o.buyer_id JOIN users s ON s.id=a.user_id
     WHERE o.buyer_id=? OR a.user_id=? ORDER BY o.updated_at DESC, o.rowid DESC`
  ).bind(id, id).all<MarketOrder>();
  c.header('Cache-Control', 'private, no-store');
  return c.json({ items: rows.results });
});

orderRoutes.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body.adId !== 'string' || !['purchase','service'].includes(body.kind) ||
      !(body.kind === 'service' ? ['meet','service'] : ['agency','meet']).includes(body.method) ||
      typeof body.details !== 'string' || body.details.trim().length < 3 || body.details.length > 400) {
    return c.json({ error: 'Revisa el tipo de pedido y los detalles de entrega.' }, 400);
  }
  const buyer = c.get('user')!.id;
  const created = await c.env.DB.prepare(
    `INSERT INTO market_orders(id, ad_id, buyer_id, kind, method, details, amount_pen)
     SELECT ?, id, ?, ?, ?, ?, price_pen FROM ads
     WHERE id=? AND user_id<>? AND type='offer' AND status='active'
       AND NOT EXISTS (SELECT 1 FROM market_orders WHERE ad_id=ads.id AND status='accepted')
     ON CONFLICT DO NOTHING RETURNING id`
  ).bind(crypto.randomUUID(), buyer, body.kind, body.method, body.details.trim(), body.adId, buyer).first();
  if (!created) return c.json({ error: 'El aviso está ocupado, ya no está disponible o ya tienes un pedido abierto. Consulta Mis pedidos.' }, 409);
  return c.json({ ok: true }, 201);
});

orderRoutes.post('/close/:adId', async (c) => {
  const adId = c.req.param('adId');
  const body = await c.req.json().catch(() => null);
  if (typeof body?.sold !== 'boolean') return c.json({ error: 'Indica el motivo del cierre.' }, 400);
  const changed = await c.env.DB.prepare(
    `UPDATE ads SET status='expired', closed_by_owner=1, sold=?, updated_at=CURRENT_TIMESTAMP
     WHERE id=? AND user_id=? AND status IN ('active','paused')
     AND (?=0 OR type='offer')
     AND NOT EXISTS (SELECT 1 FROM market_orders WHERE ad_id=ads.id AND status='accepted') RETURNING id`
  ).bind(Number(body.sold), adId, c.get('user')!.id, Number(body.sold)).first();
  if (!changed) return c.json({ error: 'No se pudo cerrar el aviso. Si tienes un pedido aceptado, finalízalo primero.' }, 409);
  await invalidateCatalogCache(c.env, adId);
  return c.json({ ok: true });
});

orderRoutes.patch('/:id/delivery', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (typeof body?.note !== 'string' || body.note.trim().length < 3 || body.note.length > 400) {
    return c.json({ error: 'Escribe entre 3 y 400 caracteres sobre la entrega.' }, 400);
  }
  const updated = await c.env.DB.prepare(
    `UPDATE market_orders SET delivery_note=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='accepted'
     AND ad_id IN (SELECT id FROM ads WHERE user_id=?) RETURNING id`
  ).bind(body.note.trim(), c.req.param('id'), c.get('user')!.id).first();
  if (!updated) return c.json({ error: 'Solo el vendedor puede coordinar la entrega de un pedido aceptado.' }, 409);
  return c.json({ ok: true });
});

orderRoutes.patch('/:id', async (c) => {
  const body = await c.req.json().catch(() => null);
  const next = body?.status;
  if (!['unpaid','accepted','rejected','cancelled','completed'].includes(next)) return c.json({ error: 'Acción inválida.' }, 400);
  const userId = c.get('user')!.id;
  const owner = next === 'cancelled' ? 'buyer_id=?' : 'ad_id IN (SELECT id FROM ads WHERE user_id=?)';
  const previous = next === 'completed' ? "status='accepted'" : "status IN ('pending','unpaid')";
  const availability = next === 'accepted' ? `AND ad_id IN (SELECT id FROM ads WHERE status='active')
     AND NOT EXISTS (SELECT 1 FROM market_orders other WHERE other.ad_id=market_orders.ad_id AND other.status='accepted')` : '';
  const changed = await c.env.DB.prepare(
    `UPDATE market_orders SET status=?, updated_at=CURRENT_TIMESTAMP
     WHERE id=? AND ${owner} AND ${previous} ${availability} RETURNING ad_id,kind`
  ).bind(next, c.req.param('id'), userId).first<{ ad_id: string; kind: string }>();
  if (!changed) return c.json({ error: 'Esta acción ya no está disponible para tu cuenta o el pedido cambió.' }, 409);
  if (next === 'completed' && changed.kind === 'purchase') await invalidateCatalogCache(c.env, changed.ad_id);
  return c.json({ ok: true });
});
