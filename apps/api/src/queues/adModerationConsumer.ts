import type { AdQueueEvent, AdStatus, MatchAlertDTO } from '@anunciaedge/shared';
import type { Bindings } from '../env.js';
import { generateEmbedding, moderateAdContent } from '../services/ai.js';
import { effectiveAdStatus, queueEventFromRow, recordModerationDecision, type LifecycleAd } from '../services/adLifecycle.js';
import { trackPlatformMetric } from '../services/metrics.js';
import { findOppositeMatchesForAd, upsertAdVector } from '../services/vectors.js';

export interface ProcessedAdOutcome {
  adId: string;
  status: AdStatus;
  reason: string;
  matchesFound: number;
}

/**
 * Lógica core de moderación + vectorización + cruce semántico Oferta↔Demanda (RF-04, RF-05, RF-08, CP-03, CP-04).
 * Reutilizable desde el consumidor de Cloudflare Queues y en pruebas unitarias/integración.
 */
export async function processAdModerationAndMatch(
  env: Bindings,
  message: AdQueueEvent,
  options?: { requireManualOfferApproval?: boolean },
): Promise<ProcessedAdOutcome> {
  const readAd = () => env.DB.prepare('SELECT * FROM ads WHERE id=?').bind(message.adId).first<LifecycleAd>();
  let ad = await readAd();
  const skipped = (row: LifecycleAd | null, reason: string): ProcessedAdOutcome => ({
    adId: message.adId, status: row ? effectiveAdStatus(row) : 'expired', reason, matchesFound: 0,
  });
  if (!ad || ad.revision !== (message.revision ?? 1) || effectiveAdStatus(ad) === 'expired') {
    return skipped(ad, 'Versión anterior o aviso vencido');
  }
  const event = queueEventFromRow(ad);
  let reason = 'Aprobación registrada';
  if (ad.moderation_status === 'pending') {
    const moderation = await moderateAdContent(env, event);
    if (options?.requireManualOfferApproval && ad.type === 'offer' && moderation.approved) {
      // Las ofertas requieren aprobación manual del administrador antes de hacerse públicas.
      trackPlatformMetric(env, {
        eventType: 'ai_moderation', route: 'queue:ad-events', district: event.district, value: 1,
      });
      return skipped(ad, 'Oferta pendiente de aprobación del administrador');
    }
    const result = await recordModerationDecision(env.DB, {
      adId: ad.id, revision: ad.revision, verdict: moderation.verdict,
      reason: moderation.reason, confidence: moderation.confidence, source: 'queue',
    });
    if (!result) return skipped(await readAd(), 'La publicación cambió durante la revisión');
    ad = result.ad;
    reason = moderation.reason;
    trackPlatformMetric(env, {
      eventType: 'ai_moderation', route: 'queue:ad-events', district: event.district,
      value: moderation.approved ? 1 : 0,
    });
  }
  if (effectiveAdStatus(ad) !== 'active' || ad.revision === ad.matched_revision) return skipped(ad, reason);

  // Los avisos programados entran aquí cuando comienza su ventana.
  const embeddingText = `${event.title} ${event.description} ${event.category} ${event.district}`;
  const vector = await generateEmbedding(env, embeddingText);

  await upsertAdVector(env, {
    id: event.adId,
    values: vector,
    metadata: {
      type: event.type,
      district: event.district,
      category: event.category,
    },
  });

  // Emparejamiento semántico con avisos del tipo opuesto (offer <-> need).
  const hits = await findOppositeMatchesForAd(env, {
    id: event.adId,
    type: event.type,
    title: event.title,
    description: event.description,
    category: event.category,
    district: event.district,
  });

  let matchesFound = 0;

  for (const hit of hits) {
    const counterpart = await env.DB.prepare(
      'SELECT id, user_id, title, type, district, price_pen FROM public_ads WHERE id = ?',
    )
      .bind(hit.id)
      .first<{
        id: string;
        user_id: string;
        title: string;
        type: 'offer' | 'need';
        district: AdQueueEvent['district'];
        price_pen: number;
      }>();

    if (!counterpart || counterpart.user_id === event.userId) {
      continue;
    }

    const matchId = `mtc-${crypto.randomUUID()}`;
    const reverseMatchId = `mtc-${crypto.randomUUID()}`;

    const visible = 'EXISTS (SELECT 1 FROM public_ads WHERE id=? AND revision=?) AND EXISTS (SELECT 1 FROM public_ads WHERE id=?)';
    const [inserted] = await env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO ad_matches (id, source_ad_id, matched_ad_id, score, notified)
         SELECT ?, ?, ?, ?, 1 WHERE ${visible}`,
      ).bind(matchId, event.adId, counterpart.id, hit.score, ad.id, ad.revision, counterpart.id),
      env.DB.prepare(
        `INSERT OR IGNORE INTO ad_matches (id, source_ad_id, matched_ad_id, score, notified)
         SELECT ?, ?, ?, ?, 1 WHERE ${visible}`,
      ).bind(reverseMatchId, counterpart.id, event.adId, hit.score, ad.id, ad.revision, counterpart.id),
    ]);
    if (!inserted?.meta.changes) continue;
    matchesFound += 1;

    // 4. Notificar en tiempo real a ambos usuarios vía Durable Object `ALERT_HUB` (RF-08)
    const alertForAuthor: MatchAlertDTO = {
      id: matchId,
      type: 'match_found',
      sourceAdId: event.adId,
      matchedAdId: counterpart.id,
      matchedTitle: counterpart.title,
      matchedType: counterpart.type,
      district: counterpart.district,
      pricePen: Number(counterpart.price_pen),
      score: hit.score,
      createdAt: new Date().toISOString(),
    };

    const alertForCounterpart: MatchAlertDTO = {
      id: reverseMatchId,
      type: 'match_found',
      sourceAdId: counterpart.id,
      matchedAdId: event.adId,
      matchedTitle: event.title,
      matchedType: event.type,
      district: event.district,
      pricePen: event.pricePen,
      score: hit.score,
      createdAt: new Date().toISOString(),
    };

    await Promise.allSettled([
      dispatchAlertToUser(env, event.userId, alertForAuthor),
      dispatchAlertToUser(env, counterpart.user_id, alertForCounterpart),
    ]);
  }

  await env.DB.prepare('UPDATE ads SET matched_revision=revision WHERE id=? AND revision=?')
    .bind(ad.id, ad.revision).run();
  return {
    adId: event.adId,
    status: 'active',
    reason,
    matchesFound,
  };
}

async function dispatchAlertToUser(
  env: Bindings,
  userId: string,
  alert: MatchAlertDTO,
): Promise<void> {
  const id = env.ALERT_HUB.idFromName(`user:${userId}`);
  const stub = env.ALERT_HUB.get(id);
  await stub.fetch('https://alert-hub.internal/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(alert),
  });
}

/**
 * Handler oficial de Cloudflare Queues (`ad-events`).
 * Procesa lotes de hasta 10 anuncios con reintento automático en caso de error transitorio.
 */
export async function handleAdEventsBatch(
  batch: MessageBatch<AdQueueEvent>,
  env: Bindings,
): Promise<void> {
  for (const message of batch.messages) {
    try {
      await processAdModerationAndMatch(env, message.body, { requireManualOfferApproval: true });
      message.ack();
    } catch (err) {
      console.error('Error procesando evento en AD_EVENTS_QUEUE:', message.body?.adId, err);
      message.retry({ delaySeconds: 15 });
    }
  }
}
