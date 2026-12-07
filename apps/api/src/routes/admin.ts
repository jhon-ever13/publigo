import { Hono } from 'hono';
import {
  moderationReviewSchema,
  resolveReportSchema,
  type AdReportDTO,
  type ModerationLogDTO,
} from '@anunciaedge/shared';
import type { AppEnv } from '../env.js';
import { optionalAuth } from '../middleware/auth.js';
import { requireZeroTrustAccess } from '../middleware/zeroTrust.js';
import { effectiveAdStatus, recordModerationDecision } from '../services/adLifecycle.js';

interface ModerationRow {
  id: string;
  ad_id: string;
  ad_title: string;
  ad_description: string;
  ad_district: string;
  verdict: 'approved' | 'rejected' | 'flagged';
  reason: string;
  ai_confidence: number;
  reviewed_by: string | null;
  created_at: string;
  revision: number;
}

export const adminRoutes = new Hono<AppEnv>();

// Todas las rutas administrativas requieren Cloudflare Zero Trust Access (RF-10, RNF-04)
adminRoutes.use('*', optionalAuth, requireZeroTrustAccess);

/**
 * GET /api/admin/overview — Salud operativa y conteos de moderación desde D1.
 */
adminRoutes.get('/overview', async (c) => {
  const [usersCount, adsByStatus, activeCampaigns, rejectedLogs, pendingOffers] = await Promise.all([
    c.env.DB.prepare('SELECT COUNT(*) AS total FROM users').first<{ total: number }>(),
    c.env.DB.prepare(`SELECT CASE
      WHEN status='expired' OR expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN 'expired'
      WHEN moderation_status='rejected' THEN 'rejected'
      WHEN status='paused' THEN 'paused'
      WHEN moderation_status='pending' THEN 'pending'
      WHEN starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN 'scheduled'
      ELSE 'active' END AS status, COUNT(*) AS total FROM ads GROUP BY 1`).all<{
      status: string;
      total: number;
    }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM campaigns WHERE payment_status = 'paid'`,
    ).first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM moderation_logs WHERE verdict != 'approved' AND reviewed_by IS NULL`,
    ).first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total FROM ads WHERE type = 'offer' AND moderation_status = 'pending'`,
    ).first<{ total: number }>(),
  ]);

  return c.json({
    usersTotal: Number(usersCount?.total ?? 0),
    adsByStatus: adsByStatus.results ?? [],
    paidCampaignsTotal: Number(activeCampaigns?.total ?? 0),
    pendingEscalations: Number(rejectedLogs?.total ?? 0) + Number(pendingOffers?.total ?? 0),
    environment: c.env.ENVIRONMENT,
  });
});

/**
 * GET /api/admin/moderation — Casos escalados o auditados por Workers AI (RF-10, CP-03).
 */
adminRoutes.get('/moderation', async (c) => {
  const verdict = c.req.query('verdict');
  const whereClause = verdict ? 'AND m.verdict = ?' : '';
  const stmt = c.env.DB.prepare(
    `SELECT m.id, m.ad_id, a.title AS ad_title, a.description AS ad_description, a.district AS ad_district,
            m.verdict, m.reason, m.ai_confidence, m.reviewed_by, m.created_at, m.revision
     FROM moderation_logs m
     JOIN ads a ON a.id = m.ad_id
     WHERE m.revision = a.revision ${whereClause}
     ORDER BY m.created_at DESC
     LIMIT 50`,
  );

  const rows = verdict
    ? await stmt.bind(verdict).all<ModerationRow>()
    : await stmt.all<ModerationRow>();

  const logs: ModerationLogDTO[] = (rows.results ?? []).map((r) => ({
    id: r.id,
    adId: r.ad_id,
    adTitle: r.ad_title,
    adDescription: r.ad_description,
    adDistrict: r.ad_district,
    verdict: r.verdict,
    reason: r.reason,
    aiConfidence: Number(r.ai_confidence),
    reviewedBy: r.reviewed_by,
    createdAt: r.created_at,
    revision: r.revision,
  }));

  if (!verdict || verdict === 'flagged') {
    const pendingOffers = await c.env.DB.prepare(
      `SELECT a.id, a.title, a.description, a.district, a.revision, a.created_at
       FROM ads a
       WHERE a.type = 'offer'
         AND a.moderation_status = 'pending'
         AND NOT EXISTS (
           SELECT 1 FROM moderation_logs m WHERE m.ad_id = a.id AND m.revision = a.revision
         )
       ORDER BY a.created_at DESC
       LIMIT 30`,
    ).all<{
      id: string;
      title: string;
      description: string;
      district: string;
      revision: number;
      created_at: string;
    }>();

    for (const offer of pendingOffers.results ?? []) {
      logs.unshift({
        id: `pending-${offer.id}-r${offer.revision}`,
        adId: offer.id,
        adTitle: offer.title,
        adDescription: offer.description,
        adDistrict: offer.district,
        verdict: 'flagged',
        reason: 'Oferta pendiente de aprobación administrativa',
        aiConfidence: 1,
        reviewedBy: null,
        createdAt: offer.created_at,
        revision: offer.revision,
      });
    }
  }

  return c.json({ logs });
});

/**
 * POST /api/admin/moderation/:adId — Decisión humana del moderador sobre un aviso escalado.
 */
adminRoutes.post('/moderation/:adId', async (c) => {
  const adId = c.req.param('adId');
  const body = await c.req.json().catch(() => null);
  const parsed = moderationReviewSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Decisión de moderación inválida', details: parsed.error.flatten() }, 400);
  }

  const result = await recordModerationDecision(c.env.DB, {
    adId,
    revision: parsed.data.revision,
    verdict: parsed.data.decision === 'approve' ? 'approved' : 'rejected',
    reason: parsed.data.reason ?? `Revisión manual: ${parsed.data.decision}`,
    confidence: 1,
    reviewerId: c.get('user')?.id,
    source: 'admin',
  });
  if (!result) return c.json({ error: 'El aviso cambió, venció o fue cerrado. Actualiza la lista.' }, 409);
  return c.json({ adId, status: effectiveAdStatus(result.ad), logId: result.logId });
});

interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: 'client' | 'mype' | 'admin';
  district: string;
  status: 'active' | 'suspended';
  avatar_key: string;
  created_at: string;
  suspended_at: string | null;
  ads_total: number;
  active_ads: number;
  orders_total: number;
}

/**
 * GET /api/admin/users — Listado paginado de cuentas con filtros y métricas básicas de actividad.
 */
adminRoutes.get('/users', async (c) => {
  const q = (c.req.query('q') ?? '').trim().toLowerCase();
  const statusFilter = c.req.query('status');
  const page = Math.max(1, Number.parseInt(c.req.query('page') ?? '1', 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(c.req.query('limit') ?? '20', 10) || 20));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const bindings: unknown[] = [];

  if (q) {
    where.push('(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.district) LIKE ?)');
    const term = `%${q}%`;
    bindings.push(term, term, term);
  }
  if (statusFilter === 'active' || statusFilter === 'suspended') {
    where.push('u.status = ?');
    bindings.push(statusFilter);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [countRow, rows] = await Promise.all([
    c.env.DB.prepare(`SELECT COUNT(*) AS total FROM users u ${whereSql}`)
      .bind(...bindings)
      .first<{ total: number }>(),
    c.env.DB.prepare(
      `SELECT u.id, u.name, u.email, u.role, u.district, u.status, u.avatar_key, u.created_at, u.suspended_at,
              (SELECT COUNT(*) FROM ads a WHERE a.user_id = u.id) AS ads_total,
              (SELECT COUNT(*) FROM public_ads p WHERE p.user_id = u.id) AS active_ads,
              (SELECT COUNT(*) FROM market_orders o LEFT JOIN ads oa ON oa.id = o.ad_id
               WHERE o.buyer_id = u.id OR oa.user_id = u.id) AS orders_total
       FROM users u
       ${whereSql}
       ORDER BY u.created_at DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(...bindings, limit, offset)
      .all<AdminUserRow>(),
  ]);

  const items = (rows.results ?? []).map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    district: u.district,
    status: u.status,
    ...(u.avatar_key ? { avatarUrl: `/api/media/${encodeURIComponent(u.avatar_key)}` } : {}),
    createdAt: u.created_at,
    suspendedAt: u.suspended_at,
    adsTotal: Number(u.ads_total ?? 0),
    activeAds: Number(u.active_ads ?? 0),
    ordersTotal: Number(u.orders_total ?? 0),
  }));

  return c.json({ items, total: Number(countRow?.total ?? 0), page, limit });
});

/**
 * GET /api/admin/users/:id/activity — Actividad completa de un usuario (publicaciones, pedidos, campañas y moderación).
 */
adminRoutes.get('/users/:id/activity', async (c) => {
  const userId = c.req.param('id');
  const userRow = await c.env.DB.prepare(
    `SELECT id, name, email, role, district, status, avatar_key, created_at, suspended_at
     FROM users WHERE id = ?`,
  )
    .bind(userId)
    .first<Omit<AdminUserRow, 'ads_total' | 'active_ads' | 'orders_total'>>();

  if (!userRow) {
    return c.json({ error: 'Cuenta no encontrada' }, 404);
  }

  const [adsRes, ordersRes, modRes, campaignsRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, type, title, category, district, price_pen, status, moderation_status,
              starts_at, expires_at, is_featured, closed_by_owner, sold, created_at
       FROM ads
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 30`,
    )
      .bind(userId)
      .all<{
        id: string;
        type: 'offer' | 'need';
        title: string;
        category: string;
        district: string;
        price_pen: number;
        status: 'pending' | 'active' | 'paused' | 'rejected' | 'expired';
        moderation_status: 'pending' | 'approved' | 'rejected';
        starts_at: string;
        expires_at: string;
        is_featured: number;
        closed_by_owner: number;
        sold: number;
        created_at: string;
      }>(),
    c.env.DB.prepare(
      `SELECT o.id, o.ad_id, a.title AS ad_title, o.buyer_id, a.user_id AS seller_id,
              o.kind, o.amount_pen, o.status, o.updated_at AS created_at
       FROM market_orders o
       LEFT JOIN ads a ON a.id = o.ad_id
       WHERE o.buyer_id = ? OR a.user_id = ?
       ORDER BY o.updated_at DESC
       LIMIT 20`,
    )
      .bind(userId, userId)
      .all<{
        id: string;
        ad_id: string;
        ad_title: string | null;
        buyer_id: string;
        seller_id: string;
        kind: string;
        amount_pen: number;
        status: string;
        created_at: string;
      }>(),
    c.env.DB.prepare(
      `SELECT m.id, m.ad_id, a.title AS ad_title, m.verdict, m.reason, m.created_at
       FROM moderation_logs m
       JOIN ads a ON a.id = m.ad_id
       WHERE a.user_id = ?
       ORDER BY m.created_at DESC
       LIMIT 20`,
    )
      .bind(userId)
      .all<{
        id: string;
        ad_id: string;
        ad_title: string;
        verdict: string;
        reason: string;
        created_at: string;
      }>(),
    c.env.DB.prepare(
      `SELECT c.id, c.ad_id, a.title AS ad_title, c.days_duration, c.amount_pen, c.payment_status, c.created_at
       FROM campaigns c
       JOIN ads a ON a.id = c.ad_id
       WHERE a.user_id = ?
       ORDER BY c.created_at DESC
       LIMIT 10`,
    )
      .bind(userId)
      .all<{
        id: string;
        ad_id: string;
        ad_title: string;
        days_duration: number;
        amount_pen: number;
        payment_status: string;
        created_at: string;
      }>(),
  ]);

  const ads = (adsRes.results ?? []).map((a) => ({
    id: a.id,
    type: a.type,
    title: a.title,
    category: a.category,
    district: a.district,
    pricePen: Number(a.price_pen),
    status: effectiveAdStatus(a),
    moderationStatus: a.moderation_status,
    isFeatured: a.is_featured === 1,
    closedByOwner: a.closed_by_owner === 1,
    sold: a.sold === 1,
    createdAt: a.created_at,
  }));

  return c.json({
    account: {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      role: userRow.role,
      district: userRow.district,
      status: userRow.status,
      ...(userRow.avatar_key ? { avatarUrl: `/api/media/${encodeURIComponent(userRow.avatar_key)}` } : {}),
      createdAt: userRow.created_at,
      suspendedAt: userRow.suspended_at,
    },
    summary: {
      adsTotal: ads.length,
      activeAds: ads.filter((a) => a.status === 'active').length,
      rejectedAds: ads.filter((a) => a.moderationStatus === 'rejected').length,
      ordersTotal: (ordersRes.results ?? []).length,
      campaignsTotal: (campaignsRes.results ?? []).length,
    },
    ads,
    orders: (ordersRes.results ?? []).map((o) => ({
      id: o.id,
      adId: o.ad_id,
      adTitle: o.ad_title ?? 'Publicación eliminada',
      roleInOrder: o.seller_id === userId ? 'seller' : 'buyer',
      kind: o.kind,
      amountPen: Number(o.amount_pen),
      status: o.status,
      createdAt: o.created_at,
    })),
    moderationLogs: (modRes.results ?? []).map((m) => ({
      id: m.id,
      adId: m.ad_id,
      adTitle: m.ad_title,
      verdict: m.verdict,
      reason: m.reason,
      createdAt: m.created_at,
    })),
    campaigns: (campaignsRes.results ?? []).map((cm) => ({
      id: cm.id,
      adId: cm.ad_id,
      adTitle: cm.ad_title,
      daysDuration: cm.days_duration,
      amountPen: Number(cm.amount_pen),
      paymentStatus: cm.payment_status,
      createdAt: cm.created_at,
    })),
  });
});

/**
 * POST /api/admin/users/:id/suspend — Bloquea/suspende una cuenta en D1.
 */
adminRoutes.post('/users/:id/suspend', async (c) => {
  const userId = c.req.param('id');
  if (c.get('user')?.id === userId) {
    return c.json({ error: 'No puedes bloquear tu propia cuenta de administración.' }, 400);
  }
  const updated = await c.env.DB.prepare(
    `UPDATE users SET status = 'suspended', suspended_at = CURRENT_TIMESTAMP WHERE id = ? RETURNING id`,
  )
    .bind(userId)
    .first<{ id: string }>();
  if (!updated) return c.json({ error: 'Cuenta no encontrada' }, 404);
  return c.json({ ok: true, id: userId, status: 'suspended' });
});

/**
 * POST /api/admin/users/:id/reactivate — Desbloquea/reactiva una cuenta en D1.
 */
adminRoutes.post('/users/:id/reactivate', async (c) => {
  const userId = c.req.param('id');
  const updated = await c.env.DB.prepare(
    `UPDATE users SET status = 'active', suspended_at = NULL WHERE id = ? RETURNING id`,
  )
    .bind(userId)
    .first<{ id: string }>();
  if (!updated) return c.json({ error: 'Cuenta no encontrada' }, 404);
  return c.json({ ok: true, id: userId, status: 'active' });
});

/**
 * POST /api/admin/users/:id/recover — Inicia recuperación de acceso para una cuenta activa.
 */
adminRoutes.post('/users/:id/recover', async (c) => {
  const userId = c.req.param('id');
  const user = await c.env.DB.prepare('SELECT id, status FROM users WHERE id = ?')
    .bind(userId)
    .first<{ id: string; status: string }>();
  if (!user) return c.json({ error: 'Cuenta no encontrada' }, 404);
  if (user.status !== 'active') {
    return c.json({ error: 'Reactiva la cuenta antes de enviar recuperación de acceso.' }, 409);
  }
  return c.json({ ok: true, id: userId });
});

/**
 * DELETE /api/admin/users/:id — Elimina permanentemente la cuenta, sus registros en D1 y sus archivos en R2.
 */
adminRoutes.delete('/users/:id', async (c) => {
  const userId = c.req.param('id');
  if (c.get('user')?.id === userId) {
    return c.json({ error: 'No puedes eliminar tu propia cuenta de administración.' }, 400);
  }

  const user = await c.env.DB.prepare('SELECT id, avatar_key FROM users WHERE id = ?')
    .bind(userId)
    .first<{ id: string; avatar_key?: string }>();
  if (!user) return c.json({ error: 'Cuenta no encontrada' }, 404);

  const userAds = await c.env.DB.prepare('SELECT media_keys FROM ads WHERE user_id = ?')
    .bind(userId)
    .all<{ media_keys: string }>();

  const r2KeysToDelete: string[] = [];
  if (user.avatar_key) r2KeysToDelete.push(user.avatar_key);
  for (const row of userAds.results ?? []) {
    try {
      const keys = JSON.parse(row.media_keys || '[]');
      if (Array.isArray(keys)) {
        for (const k of keys) {
          if (typeof k === 'string' && k) r2KeysToDelete.push(k);
        }
      }
    } catch {
      // Ignorar JSON inválido
    }
  }

  // Eliminar la cuenta en D1 (cascada automática sobre ads, market_orders, campaigns y moderation_logs)
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();

  // Limpiar archivos en R2 sin bloquear la respuesta si alguno ya no existía
  await Promise.allSettled(r2KeysToDelete.map((key) => c.env.MEDIA_BUCKET.delete(key)));

  return c.json({ ok: true, id: userId, deletedMediaCount: r2KeysToDelete.length });
});

interface ReportRow {
  id: string;
  ad_id: string;
  ad_title: string;
  ad_district: string;
  ad_status: 'pending' | 'active' | 'paused' | 'rejected' | 'expired';
  ad_moderation_status: 'pending' | 'approved' | 'rejected';
  ad_starts_at: string;
  ad_expires_at: string;
  ad_closed_by_owner: number;
  reporter_id: string;
  reporter_name: string;
  reporter_email: string;
  reason: AdReportDTO['reason'];
  details: string;
  status: AdReportDTO['status'];
  resolution_note: string;
  resolved_by: string | null;
  created_at: string;
  resolved_at: string | null;
}

/**
 * GET /api/admin/reports — Listado de reportes ciudadanos desde D1.
 */
adminRoutes.get('/reports', async (c) => {
  const statusFilter = c.req.query('status');
  const whereClause =
    statusFilter === 'open' || statusFilter === 'resolved' || statusFilter === 'dismissed'
      ? 'WHERE r.status = ?'
      : '';
  const stmt = c.env.DB.prepare(
    `SELECT r.id, r.ad_id, a.title AS ad_title, a.district AS ad_district,
            a.status AS ad_status, a.moderation_status AS ad_moderation_status,
            a.starts_at AS ad_starts_at, a.expires_at AS ad_expires_at,
            a.closed_by_owner AS ad_closed_by_owner,
            r.reporter_id, u.name AS reporter_name, u.email AS reporter_email,
            r.reason, r.details, r.status, r.resolution_note, r.resolved_by,
            r.created_at, r.resolved_at
     FROM ad_reports r
     JOIN ads a ON a.id = r.ad_id
     JOIN users u ON u.id = r.reporter_id
     ${whereClause}
     ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END, r.created_at DESC
     LIMIT 60`,
  );

  const rows = whereClause
    ? await stmt.bind(statusFilter).all<ReportRow>()
    : await stmt.all<ReportRow>();

  const items: AdReportDTO[] = (rows.results ?? []).map((r) => ({
    id: r.id,
    adId: r.ad_id,
    adTitle: r.ad_title,
    adDistrict: r.ad_district,
    adStatus: effectiveAdStatus({
      status: r.ad_status,
      moderation_status: r.ad_moderation_status,
      starts_at: r.ad_starts_at,
      expires_at: r.ad_expires_at,
    }),
    reporterId: r.reporter_id,
    reporterName: r.reporter_name,
    reporterEmail: r.reporter_email,
    reason: r.reason,
    details: r.details,
    status: r.status,
    resolutionNote: r.resolution_note,
    resolvedBy: r.resolved_by,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
  }));

  return c.json({ items });
});

/**
 * POST /api/admin/reports/:id/resolve — Resuelve un reporte (descartar o retirar/rechazar el aviso).
 */
adminRoutes.post('/reports/:id/resolve', async (c) => {
  const reportId = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = resolveReportSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Acción de resolución inválida.' }, 400);
  }

  const report = await c.env.DB.prepare('SELECT id, ad_id, status FROM ad_reports WHERE id = ?')
    .bind(reportId)
    .first<{ id: string; ad_id: string; status: string }>();
  if (!report) {
    return c.json({ error: 'Reporte no encontrado.' }, 404);
  }

  const reviewerId = c.get('user')?.id ?? null;
  const note =
    parsed.data.note?.trim() ||
    (parsed.data.action === 'reject_ad'
      ? 'Aviso retirado por moderación tras reporte ciudadano.'
      : 'Reporte revisado y descartado.');

  if (parsed.data.action === 'reject_ad') {
    const adRow = await c.env.DB.prepare('SELECT revision FROM ads WHERE id = ?')
      .bind(report.ad_id)
      .first<{ revision: number }>();
    if (adRow) {
      await recordModerationDecision(c.env.DB, {
        adId: report.ad_id,
        revision: adRow.revision,
        verdict: 'rejected',
        reason: note,
        confidence: 1,
        reviewerId: reviewerId ?? undefined,
        source: 'admin',
      });
    }
  }

  const nextStatus = parsed.data.action === 'reject_ad' ? 'resolved' : 'dismissed';
  await c.env.DB.prepare(
    `UPDATE ad_reports
     SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
  )
    .bind(nextStatus, note, reviewerId, reportId)
    .run();

  return c.json({ ok: true, id: reportId, status: nextStatus, adId: report.ad_id });
});
