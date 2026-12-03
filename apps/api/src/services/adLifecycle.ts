import type { AdQueueEvent, AdStatus } from '@anunciaedge/shared';
import type { Bindings } from '../env.js';

interface AdWindow {
  status: AdStatus;
  moderation_status: 'pending' | 'approved' | 'rejected';
  starts_at: string;
  expires_at: string;
}

export interface LifecycleAd extends AdWindow {
  id: string;
  user_id: string;
  type: AdQueueEvent['type'];
  title: string;
  description: string;
  category: AdQueueEvent['category'];
  district: AdQueueEvent['district'];
  price_pen: number;
  revision: number;
  matched_revision: number;
}

export function effectiveAdStatus(row: AdWindow, nowIso = new Date().toISOString()): AdStatus {
  if (row.status === 'expired' || row.expires_at <= nowIso) return 'expired';
  if (row.status === 'rejected' || row.moderation_status === 'rejected') return 'rejected';
  if (row.status === 'paused') return 'paused';
  if (row.moderation_status !== 'approved') return 'pending';
  return row.starts_at > nowIso ? 'scheduled' : 'active';
}

export function queueEventFromRow(row: Omit<LifecycleAd, keyof AdWindow | 'matched_revision'>): AdQueueEvent {
  return {
    adId: row.id, userId: row.user_id, type: row.type, title: row.title,
    description: row.description, category: row.category, district: row.district,
    pricePen: row.price_pen, revision: row.revision,
  };
}

interface ModerationDecision {
  adId: string;
  revision: number;
  verdict: 'approved' | 'rejected' | 'flagged';
  reason: string;
  confidence: number;
  reviewerId?: string | null;
  source: 'queue' | 'admin';
}

export async function recordModerationDecision(db: D1Database, decision: ModerationDecision) {
  // El log y la transición corresponden a la misma versión y al mismo instante.
  const now = new Date().toISOString();
  const eligible = `id=? AND revision=? AND closed_by_owner=0 AND status<>'expired' AND expires_at>?
    ${decision.source === 'queue' ? "AND moderation_status='pending' AND status IN ('pending','paused')" : ''}`;
  const bindings = [decision.adId, decision.revision, now];
  const logId = `mod-${crypto.randomUUID()}`;
  const moderation = decision.verdict === 'approved' ? 'approved' : 'rejected';
  const [, changed] = await db.batch<LifecycleAd>([
    db.prepare(`INSERT INTO moderation_logs (id,ad_id,verdict,reason,ai_confidence,reviewed_by,revision)
      SELECT ?,id,?,?,?,?,revision FROM ads WHERE ${eligible}`)
      .bind(logId, decision.verdict, decision.reason, decision.confidence, decision.reviewerId ?? null, ...bindings),
    db.prepare(`UPDATE ads SET moderation_status=?,
      status=CASE WHEN status='paused' THEN 'paused' WHEN ?='rejected' THEN 'rejected'
        WHEN starts_at>? THEN 'pending' ELSE 'active' END, updated_at=CURRENT_TIMESTAMP
      WHERE ${eligible} RETURNING *`).bind(moderation, moderation, now, ...bindings),
  ]);
  const ad = changed?.results[0];
  return ad ? { ad, logId } : null;
}

/** Reconciliar con el reloj de D1; cada transición y su evento de auditoría son atómicos. */
export async function runAdLifecycle(env: Pick<Bindings, 'DB' | 'AD_EVENTS_QUEUE'>): Promise<void> {
  const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
  await env.DB.batch([
    env.DB.prepare(`UPDATE ads SET status='expired',updated_at=CURRENT_TIMESTAMP
      WHERE closed_by_owner=0 AND status IN ('pending','active','paused','rejected') AND expires_at<=${now}`),
    env.DB.prepare(`UPDATE ads SET status='active',updated_at=CURRENT_TIMESTAMP, last_lifecycle_attempt=0
      WHERE closed_by_owner=0 AND status='pending' AND moderation_status='approved'
        AND starts_at<=${now} AND expires_at>${now}`),
  ]);

  // Recuperar envíos fallidos y coincidencias pendientes, incluidos avisos que
  // acaban de iniciar. Reservar el lote en D1 evita duplicados entre dos cron.
  const due = await env.DB.prepare(`UPDATE ads SET last_lifecycle_attempt=unixepoch() WHERE id IN (
    SELECT id FROM ads WHERE closed_by_owner=0 AND last_lifecycle_attempt<=unixepoch()-300
      AND expires_at>${now} AND (moderation_status='pending' OR matched_revision<>revision)
      AND ((moderation_status='pending' AND status IN ('pending','paused'))
        OR (moderation_status='approved' AND status='active' AND starts_at<=${now} AND matched_revision<>revision))
    ORDER BY last_lifecycle_attempt,id LIMIT 50
  ) RETURNING *`).all<LifecycleAd>();
  if (due.results.length > 0) {
    await env.AD_EVENTS_QUEUE.sendBatch(due.results.map(row => ({ body: queueEventFromRow(row) })));
  }
}
