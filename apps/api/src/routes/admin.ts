import { Hono } from 'hono';
import { moderationReviewSchema, type ModerationLogDTO } from '@anunciaedge/shared';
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
  const [usersCount, adsByStatus, activeCampaigns, rejectedLogs] = await Promise.all([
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
  ]);

  return c.json({
    usersTotal: Number(usersCount?.total ?? 0),
    adsByStatus: adsByStatus.results ?? [],
    paidCampaignsTotal: Number(activeCampaigns?.total ?? 0),
    pendingEscalations: Number(rejectedLogs?.total ?? 0),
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
