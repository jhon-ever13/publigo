import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env.js';
import { trackPlatformMetric } from '../services/metrics.js';

interface Bucket {
  count: number;
  resetAt: number;
}

const memoryBuckets = new Map<string, Bucket>();

export function resetRateLimitsForTests(): void {
  memoryBuckets.clear();
}

export interface RateLimitOptions {
  scope: string;
  limit: number;
  windowSeconds: number;
}

/**
 * Rate Limiting por IP/usuario en el borde (RNF-04, RNF-06, CP-08).
 * Protege rutas costosas como `/api/ai/enhance` y autenticación sin escribir en KV.
 */
export function rateLimit(options: RateLimitOptions) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const ip =
      c.req.header('CF-Connecting-IP') ||
      c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() ||
      '127.0.0.1';
    const userId = c.get('user')?.id;
    const key = `${options.scope}:${userId ?? ip}`;
    const now = Date.now();
    const windowMs = options.windowSeconds * 1000;

    let bucket = memoryBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      memoryBuckets.set(key, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, options.limit - bucket.count);
    c.header('X-RateLimit-Limit', String(options.limit));
    c.header('X-RateLimit-Remaining', String(remaining));
    c.header('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > options.limit) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      c.header('Retry-After', String(retryAfter));

      trackPlatformMetric(c.env, {
        eventType: 'rate_limited',
        route: options.scope,
        district: c.get('user')?.district ?? 'unknown',
        value: 1,
      });

      return c.json(
        {
          error: 'Límite de peticiones excedido. Intenta nuevamente en unos segundos.',
          code: 'RATE_LIMITED',
          retryAfterSeconds: retryAfter,
        },
        429,
      );
    }

    await next();
  });
}
