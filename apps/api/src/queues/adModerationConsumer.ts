import type { AdQueueEvent, MatchAlertDTO } from '@anunciaedge/shared';
import type { Bindings } from '../env.js';
import { generateEmbedding, moderateAdContent } from '../services/ai.js';
import { invalidateCatalogCache } from '../services/cache.js';
import { trackPlatformMetric } from '../services/metrics.js';
import { findOppositeMatchesForAd, upsertAdVector } from '../services/vectors.js';

export interface ProcessedAdOutcome {
  adId: string;
  status: 'active' | 'rejected' | 'expired';
  reason: string;
  matchesFound: number;
}

/**
 * Lógica core de moderación + vectorización + cruce semántico Oferta↔Demanda (RF-04, RF-05, RF-08, CP-03, CP-04).
 * Reutilizable desde el consumidor de Cloudflare Queues y en pruebas unitarias/integración.
 */
export async function processAdModerationAndMatch(
  env: Bindings,
  event: AdQueueEvent,
): Promise<ProcessedAdOutcome> {
  const moderation = await moderateAdContent(env, {
    title: event.title,
    description: event.description,
    category: event.category,
    district: event.district,
  });

  const logId = `mod-${crypto.randomUUID()}`;
  await env.DB.prepare(
    `INSERT INTO moderation_logs (id, ad_id, verdict, reason, ai_confidence)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(logId, event.adId, moderation.verdict, moderation.reason, moderation.confidence)
    .run();

  trackPlatformMetric(env, {
    eventType: 'ai_moderation',
    route: 'queue:ad-events',
    district: event.district,
    value: moderation.approved ? 1 : 0,
  });

  if (!moderation.approved) {
    const updated = await env.DB.prepare(
      `UPDATE ads SET status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND closed_by_owner=0`,
    )
      .bind(event.adId)
      .run();

    return {
      adId: event.adId,
      status: updated.meta.changes ? 'rejected' : 'expired',
      reason: moderation.reason,
      matchesFound: 0,
    };
  }

  // 1. Generar embedding e indexar en Vectorize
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

  // 2. Activar anuncio en D1 e invalidar caché de catálogo en KV
  const updated = await env.DB.prepare(
    `UPDATE ads SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND closed_by_owner=0`,
  )
    .bind(event.adId)
    .run();

  if (!updated.meta.changes) return { adId: event.adId, status: 'expired', reason: 'Aviso cerrado', matchesFound: 0 };
  await invalidateCatalogCache(env, event.adId);

  // 3. Emparejamiento semántico con avisos del tipo opuesto (offer <-> need)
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
      'SELECT id, user_id, title, type, district, price_pen FROM ads WHERE id = ? AND status = \'active\'',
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

    matchesFound += 1;
    const matchId = `mtc-${crypto.randomUUID()}`;
    const reverseMatchId = `mtc-${crypto.randomUUID()}`;

    await env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO ad_matches (id, source_ad_id, matched_ad_id, score, notified)
         VALUES (?, ?, ?, ?, 1)`,
      ).bind(matchId, event.adId, counterpart.id, hit.score),
      env.DB.prepare(
        `INSERT OR IGNORE INTO ad_matches (id, source_ad_id, matched_ad_id, score, notified)
         VALUES (?, ?, ?, ?, 1)`,
      ).bind(reverseMatchId, counterpart.id, event.adId, hit.score),
    ]);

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

  return {
    adId: event.adId,
    status: 'active',
    reason: moderation.reason,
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
      await processAdModerationAndMatch(env, message.body);
      message.ack();
    } catch (err) {
      console.error('Error procesando evento en AD_EVENTS_QUEUE:', message.body?.adId, err);
      message.retry({ delaySeconds: 15 });
    }
  }
}
