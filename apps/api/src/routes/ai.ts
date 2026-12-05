import { Hono } from 'hono';
import { draftAdSchema, enhanceAdSchema } from '@anunciaedge/shared';
import type { AppEnv } from '../env.js';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { verifyTurnstileToken } from '../middleware/turnstile.js';
import { enhanceAdCopy, generateAdDraft } from '../services/ai.js';
import { trackPlatformMetric } from '../services/metrics.js';

export const aiRoutes = new Hono<AppEnv>();

/**
 * POST /api/ai/enhance — Mejora de redacción con Workers AI (RF-04, RNF-06, CP-08).
 * Exige JWT + Rate Limiting estricto (5 req/min) + Turnstile en producción para proteger cuota de IA.
 */
aiRoutes.post(
  '/enhance',
  requireAuth,
  rateLimit({ scope: 'ai:enhance', limit: 5, windowSeconds: 60 }),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = enhanceAdSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Datos inválidos para mejorar redacción', details: parsed.error.flatten() }, 400);
    }

    if (c.env.ENVIRONMENT === 'production' || parsed.data.turnstileToken) {
      const turnstile = await verifyTurnstileToken(
        parsed.data.turnstileToken,
        c.req.header('CF-Connecting-IP'),
        c.env,
      );
      if (!turnstile.success) {
        return c.json({ error: 'Validación Turnstile requerida para usar IA' }, 403);
      }
    }

    const result = await enhanceAdCopy(c.env, parsed.data);

    trackPlatformMetric(c.env, {
      eventType: 'ai_enhance',
      route: '/api/ai/enhance',
      district: parsed.data.district ?? c.get('user')?.district ?? 'Huamanga',
      value: 1,
    });

    return c.json(result);
  },
);

/**
 * POST /api/ai/draft — Genera un borrador completo de aviso/oferta desde una idea breve con Workers AI.
 * Protegido con JWT + Rate Limiting (5 req/min) + Turnstile en producción.
 */
aiRoutes.post(
  '/draft',
  requireAuth,
  rateLimit({ scope: 'ai:draft', limit: 5, windowSeconds: 60 }),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = draftAdSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: 'Describe brevemente tu aviso (mínimo 8 caracteres)', details: parsed.error.flatten() },
        400,
      );
    }

    if (c.env.ENVIRONMENT === 'production' || parsed.data.turnstileToken) {
      const turnstile = await verifyTurnstileToken(
        parsed.data.turnstileToken,
        c.req.header('CF-Connecting-IP'),
        c.env,
      );
      if (!turnstile.success) {
        return c.json({ error: 'Validación Turnstile requerida para usar IA' }, 403);
      }
    }

    const draft = await generateAdDraft(c.env, {
      prompt: parsed.data.prompt,
      preferredType: parsed.data.preferredType,
      district: parsed.data.district ?? c.get('user')?.district,
    });

    trackPlatformMetric(c.env, {
      eventType: 'ai_draft',
      route: '/api/ai/draft',
      district: draft.district,
      value: 1,
    });

    return c.json(draft);
  },
);
