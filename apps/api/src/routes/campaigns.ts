import { Hono } from 'hono';
import {
  CAMPAIGN_PLANS,
  campaignWebhookSchema,
  createCampaignSchema,
  type CampaignDTO,
} from '@anunciaedge/shared';
import type { AppEnv } from '../env.js';
import { requireAuth } from '../middleware/auth.js';
import { verifyHmacHex } from '../services/crypto.js';
import { activateCampaignInD1 } from '../workflows/CampaignLifecycleWorkflow.js';

interface CampaignRow {
  id: string;
  ad_id: string;
  workflow_instance_id: string | null;
  days_duration: 3 | 7 | 15;
  amount_pen: number;
  payment_status: 'pending' | 'paid' | 'failed';
  starts_at: string | null;
  expires_at: string | null;
  created_at: string;
}

function toCampaignDTO(row: CampaignRow): CampaignDTO {
  return {
    id: row.id,
    adId: row.ad_id,
    workflowInstanceId: row.workflow_instance_id,
    daysDuration: row.days_duration,
    amountPen: Number(row.amount_pen),
    paymentStatus: row.payment_status,
    startsAt: row.starts_at,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

const DEFAULT_DEV_WEBHOOK_SECRET = 'anunciaedge-local-webhook-secret';

export const campaignsRoutes = new Hono<AppEnv>();

/**
 * GET /api/campaigns/plans — Planes de campaña destacada en S/ (3, 7, 15 días).
 */
campaignsRoutes.get('/plans', (c) => {
  return c.json({ plans: Object.values(CAMPAIGN_PLANS) });
});

/**
 * GET /api/campaigns/mine — Campañas del usuario autenticado (lectura fuerte en D1).
 */
campaignsRoutes.get('/mine', requireAuth, async (c) => {
  const user = c.get('user')!;
  const rows = await c.env.DB.prepare(
    `SELECT c.*
     FROM campaigns c
     JOIN ads a ON a.id = c.ad_id
     WHERE a.user_id = ?
     ORDER BY c.created_at DESC`,
  )
    .bind(user.id)
    .all<CampaignRow>();

  return c.json({ items: (rows.results ?? []).map(toCampaignDTO) });
});

/**
 * POST /api/campaigns — Crea una campaña destacada en D1 y lanza instancia duradera de Cloudflare Workflows (RF-09).
 */
campaignsRoutes.post('/', requireAuth, async (c) => {
  const user = c.get('user')!;
  const body = await c.req.json().catch(() => null);
  const parsed = createCampaignSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Datos de campaña inválidos', details: parsed.error.flatten() }, 400);
  }

  const { adId, daysDuration } = parsed.data;
  const plan = CAMPAIGN_PLANS[daysDuration];

  const ad = await c.env.DB.prepare('SELECT id, user_id, status FROM ads WHERE id = ?')
    .bind(adId)
    .first<{ id: string; user_id: string; status: string }>();

  if (!ad) {
    return c.json({ error: 'Anuncio no encontrado' }, 404);
  }
  if (ad.user_id !== user.id && user.role !== 'admin') {
    return c.json({ error: 'Solo el propietario puede destacar este anuncio' }, 403);
  }
  if (ad.status === 'rejected') {
    return c.json({ error: 'No se puede destacar un anuncio rechazado por moderación' }, 400);
  }

  const campaignId = `cmp-${crypto.randomUUID()}`;
  let workflowInstanceId: string | null = null;

  if (c.env.CAMPAIGN_WORKFLOW) {
    try {
      const testSleep =
        c.env.ENVIRONMENT === 'test' ? c.req.header('X-Test-Sleep') ?? undefined : undefined;
      const instance = await c.env.CAMPAIGN_WORKFLOW.create({
        id: campaignId,
        params: {
          campaignId,
          adId,
          daysDuration,
          amountPen: plan.amountPen,
          ...(testSleep ? { testSleepDuration: testSleep } : {}),
        },
      });
      workflowInstanceId = instance.id;
    } catch {
      workflowInstanceId = campaignId;
    }
  }

  await c.env.DB.prepare(
    `INSERT INTO campaigns (id, ad_id, workflow_instance_id, days_duration, amount_pen, payment_status)
     VALUES (?, ?, ?, ?, ?, 'pending')`,
  )
    .bind(campaignId, adId, workflowInstanceId, daysDuration, plan.amountPen)
    .run();

  const created = await c.env.DB.prepare('SELECT * FROM campaigns WHERE id = ?')
    .bind(campaignId)
    .first<CampaignRow>();

  return c.json(
    {
      campaign: created ? toCampaignDTO(created) : null,
      paymentInstructions: {
        amountPen: plan.amountPen,
        currency: 'PEN',
        reference: campaignId,
        webhookEndpoint: `/api/campaigns/${campaignId}/webhook`,
      },
    },
    201,
  );
});

/**
 * POST /api/campaigns/:id/webhook — Webhook idempotente de confirmación de pago (Yape/Plin/Pasarela).
 * Verifica firma HMAC-SHA256 en `X-Webhook-Signature` y despierta el Workflow (`payment-confirmed`).
 */
campaignsRoutes.post('/:id/webhook', async (c) => {
  const campaignId = c.req.param('id');
  const rawBody = await c.req.text();
  const signature = c.req.header('X-Webhook-Signature');
  const local = c.env.ENVIRONMENT === 'dev' || c.env.ENVIRONMENT === 'test';
  const secret = c.env.WEBHOOK_SECRET || (local ? DEFAULT_DEV_WEBHOOK_SECRET : undefined);
  if (!secret) return c.json({ error: 'Webhook sin configurar' }, 503);
  if (!local || signature) {
    if (!signature || !(await verifyHmacHex(rawBody, signature, secret))) {
      return c.json({ error: 'Firma de webhook inválida' }, 401);
    }
  }

  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(rawBody);
  } catch {
    return c.json({ error: 'Payload JSON inválido' }, 400);
  }

  const parsed = campaignWebhookSchema.safeParse(jsonBody);
  if (!parsed.success) {
    return c.json({ error: 'Estructura de webhook inválida', details: parsed.error.flatten() }, 400);
  }

  const campaign = await c.env.DB.prepare('SELECT * FROM campaigns WHERE id = ?')
    .bind(campaignId)
    .first<CampaignRow>();

  if (!campaign) {
    return c.json({ error: 'Campaña no encontrada' }, 404);
  }
  if (Math.round(campaign.amount_pen * 100) !== Math.round(parsed.data.amountPen * 100)) {
    return c.json({ error: 'El importe no corresponde a la campaña.' }, 400);
  }

  // Idempotencia: si ya fue procesada como pagada, responder 200 sin duplicar
  if (campaign.payment_status === 'paid') {
    return c.json({ campaign: toCampaignDTO(campaign), idempotent: true });
  }

  // Despertar la instancia de Cloudflare Workflows si existe
  let workflowNotified = false;
  if (c.env.CAMPAIGN_WORKFLOW && campaign.workflow_instance_id) {
    try {
      const instance = await c.env.CAMPAIGN_WORKFLOW.get(campaign.workflow_instance_id);
      await instance.sendEvent({
        type: 'payment-confirmed',
        payload: parsed.data,
      });
      workflowNotified = true;
    } catch {
      workflowNotified = false;
    }
  }

  // Reflejar el resultado inmediatamente en D1.
  if (parsed.data.status === 'paid') {
    await activateCampaignInD1(c.env, {
      campaignId: campaign.id,
      adId: campaign.ad_id,
      daysDuration: campaign.days_duration,
      paymentReference: parsed.data.paymentReference,
    });
  } else {
    await c.env.DB.prepare(
      `UPDATE campaigns SET payment_status = 'failed', payment_reference = ? WHERE id = ?`,
    )
      .bind(parsed.data.paymentReference, campaign.id)
      .run();
  }

  const updated = await c.env.DB.prepare('SELECT * FROM campaigns WHERE id = ?')
    .bind(campaignId)
    .first<CampaignRow>();

  return c.json({
    campaign: updated ? toCampaignDTO(updated) : null,
    workflowNotified,
  });
});
