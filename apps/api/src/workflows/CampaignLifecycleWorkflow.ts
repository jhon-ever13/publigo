import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import type { Bindings } from '../env.js';
import { invalidateCatalogCache } from '../services/cache.js';

export interface CampaignWorkflowParams {
  campaignId: string;
  adId: string;
  daysDuration: 3 | 7 | 15;
  amountPen: number;
  /** Sobrescritura opcional de duración de sleep para pruebas rápidas (ej. "1 second") */
  testSleepDuration?: string;
}

export interface PaymentConfirmedPayload {
  paymentReference: string;
  status: 'paid' | 'failed';
  amountPen: number;
}

/**
 * Paso idempotente 1: Activar campaña destacada en D1 e invalidar caché KV.
 * Reutilizable tanto por `CampaignLifecycleWorkflow` como en pruebas unitarias (CP-06).
 */
export async function activateCampaignInD1(
  env: Pick<Bindings, 'DB' | 'CATALOG_KV'>,
  params: {
    campaignId: string;
    adId: string;
    daysDuration: number;
    paymentReference: string;
  },
): Promise<{ startsAt: string; expiresAt: string }> {
  const now = new Date();
  const expires = new Date(now.getTime() + params.daysDuration * 24 * 60 * 60 * 1000);
  const startsAt = now.toISOString();
  const expiresAt = expires.toISOString();

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE campaigns
       SET payment_status = 'paid',
           payment_reference = ?,
           starts_at = COALESCE(starts_at, ?),
           expires_at = COALESCE(expires_at, ?)
       WHERE id = ?`,
    ).bind(params.paymentReference, startsAt, expiresAt, params.campaignId),
    env.DB.prepare(
      `UPDATE ads
       SET is_featured = 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    ).bind(params.adId),
  ]);

  await invalidateCatalogCache(env, params.adId);
  return { startsAt, expiresAt };
}

/**
 * Paso idempotente 2: Expirar campaña destacada en D1 e invalidar caché KV.
 */
export async function expireCampaignInD1(
  env: Pick<Bindings, 'DB' | 'CATALOG_KV'>,
  params: { campaignId: string; adId: string },
): Promise<void> {
  // Solo revierte `is_featured = 0` si no existe otra campaña pagada vigente para el mismo anuncio
  const otherActive = await env.DB.prepare(
    `SELECT id FROM campaigns
     WHERE ad_id = ?
       AND id != ?
       AND payment_status = 'paid'
       AND expires_at > CURRENT_TIMESTAMP
     LIMIT 1`,
  )
    .bind(params.adId, params.campaignId)
    .first<{ id: string }>();

  if (!otherActive) {
    await env.DB.prepare(
      `UPDATE ads
       SET is_featured = 0, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    )
      .bind(params.adId)
      .run();
  }

  await invalidateCatalogCache(env, params.adId);
}

/**
 * Cloudflare Workflow duradero `CampaignLifecycleWorkflow` (RF-09, ADR-04, CP-06).
 * 1. Espera confirmación de pago vía `step.waitForEvent('payment-confirmed')`.
 * 2. Activa `is_featured = 1` en D1 e invalida caché de destacados en KV.
 * 3. Duerme la duración contratada (3, 7 o 15 días) mediante `step.sleep(...)`.
 * 4. Desactiva automáticamente `is_featured = 0` al vencer e invalida caché KV.
 */
export class CampaignLifecycleWorkflow extends WorkflowEntrypoint<Bindings, CampaignWorkflowParams> {
  async run(event: WorkflowEvent<CampaignWorkflowParams>, step: WorkflowStep) {
    const { campaignId, adId, daysDuration, testSleepDuration } = event.payload;

    const paymentEvent = await step.waitForEvent<PaymentConfirmedPayload>('wait-payment-webhook', {
      type: 'payment-confirmed',
      timeout: '24 hours',
    });

    if (paymentEvent.payload.status !== 'paid') {
      await step.do('mark-payment-failed', async () => {
        await this.env.DB.prepare(
          `UPDATE campaigns SET payment_status = 'failed', payment_reference = ? WHERE id = ?`,
        )
          .bind(paymentEvent.payload.paymentReference, campaignId)
          .run();
      });
      return { campaignId, status: 'failed' };
    }

    const schedule = await step.do(
      'activate-featured-campaign',
      {
        retries: { limit: 3, delay: '5 seconds', backoff: 'exponential' },
      },
      async () =>
        activateCampaignInD1(this.env, {
          campaignId,
          adId,
          daysDuration,
          paymentReference: paymentEvent.payload.paymentReference,
        }),
    );

    const sleepSpec = (testSleepDuration ?? `${daysDuration} days`) as Parameters<
      WorkflowStep['sleep']
    >[1];
    await step.sleep('wait-campaign-expiration', sleepSpec);

    await step.do(
      'expire-featured-campaign',
      {
        retries: { limit: 3, delay: '5 seconds', backoff: 'exponential' },
      },
      async () => {
        await expireCampaignInD1(this.env, { campaignId, adId });
      },
    );

    return {
      campaignId,
      adId,
      status: 'completed',
      startsAt: schedule.startsAt,
      expiresAt: schedule.expiresAt,
    };
  }
}
