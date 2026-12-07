import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AdQueueEvent } from '@anunciaedge/shared';
import type { AppEnv, Bindings } from './env.js';
import { authRoutes } from './routes/auth.js';
import { adsRoutes, mediaRoutes } from './routes/ads.js';
import { searchRoutes } from './routes/search.js';
import { aiRoutes } from './routes/ai.js';
import { chatRoutes } from './routes/chat.js';
import { campaignsRoutes } from './routes/campaigns.js';
import { analyticsRoutes } from './routes/analytics.js';
import { adminRoutes } from './routes/admin.js';
import { orderRoutes } from './routes/orders.js';
import { handleAdEventsBatch } from './queues/adModerationConsumer.js';
import { runAdLifecycle } from './services/adLifecycle.js';

export { AdChatRoom } from './durable/AdChatRoom.js';
export { UserAlertHub } from './durable/UserAlertHub.js';
export { CampaignLifecycleWorkflow } from './workflows/CampaignLifecycleWorkflow.js';

export const app = new Hono<AppEnv>();

// Request ID + observabilidad estructurada (RNF-07)
app.use('*', async (c, next) => {
  const requestId = c.req.header('CF-Ray') ?? crypto.randomUUID();
  c.set('requestId', requestId);
  c.header('X-Request-Id', requestId);
  const started = Date.now();
  await next();
  c.header('X-Server-Time', new Date().toISOString());
  const durationMs = Date.now() - started;
  if (c.env.ENVIRONMENT !== 'test') {
    console.log(
      JSON.stringify({
        level: 'info',
        requestId,
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs,
      }),
    );
  }
});

// CORS configurado para Cloudflare Pages PWA
app.use('/api/*', async (c, next) => {
  const rawOrigin = c.env.CORS_ORIGIN || '*';
  const allowedOrigins =
    rawOrigin === '*'
      ? '*'
      : [
          ...rawOrigin
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
          'http://localhost:5173',
          'http://127.0.0.1:5173',
        ];
  const middleware = cors({
    origin: allowedOrigins,
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Webhook-Signature', 'Cf-Access-Jwt-Assertion'],
    exposeHeaders: ['X-Cache', 'X-RateLimit-Remaining', 'X-Request-Id', 'X-Server-Time'],
    maxAge: 86400,
  });
  return middleware(c, next);
});

app.get('/api/health', (c) => {
  return c.json({
    service: 'publigo-api',
    status: 'ok',
    stack: '100% Cloudflare Developer Platform',
    environment: c.env.ENVIRONMENT,
    bindings: {
      d1: Boolean(c.env.DB),
      kv: Boolean(c.env.CATALOG_KV),
      r2: Boolean(c.env.MEDIA_BUCKET),
      durableObjects: Boolean(c.env.CHAT_ROOM && c.env.ALERT_HUB),
      queues: Boolean(c.env.AD_EVENTS_QUEUE),
      workflows: Boolean(c.env.CAMPAIGN_WORKFLOW),
      analyticsEngine: Boolean(c.env.AD_METRICS),
      aiMode: c.env.AI_MODE ?? 'local_fallback',
    },
  });
});

// Montar módulos de dominio (incluye alias neutrales anti-AdBlock para navegadores con bloqueadores)
app.route('/api/auth', authRoutes);
app.route('/api/ads', adsRoutes);
app.route('/api/listings', adsRoutes);
app.route('/api/media', mediaRoutes);
app.route('/api/search', searchRoutes);
app.route('/api/ai', aiRoutes);
app.route('/api', chatRoutes);
app.route('/api/campaigns', campaignsRoutes);
app.route('/api/promotions', campaignsRoutes);
app.route('/api/analytics', analyticsRoutes);
app.route('/api/stats', analyticsRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/orders', orderRoutes);

app.notFound((c) => c.json({ error: 'Ruta no encontrada en PubliGo API' }, 404));

app.onError((err, c) => {
  console.error('Unhandled Worker error:', err);
  return c.json(
    {
      error: 'Error interno en el borde de PubliGo',
      requestId: c.get('requestId'),
    },
    500,
  );
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Bindings): Promise<void> {
    await runAdLifecycle(env);
  },
  async queue(batch: MessageBatch<AdQueueEvent>, env: Bindings): Promise<void> {
    await handleAdEventsBatch(batch, env);
  },
};
