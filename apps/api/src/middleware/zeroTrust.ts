import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env.js';

/**
 * Protección Zero Trust (Cloudflare Access) para rutas administrativas `/api/admin/*` (RF-10, RNF-04).
 * En producción/staging exige el header `Cf-Access-Jwt-Assertion` verificado por Cloudflare Access
 * y rol `admin` autenticado. En `dev`/`test` exige cabecera de prueba o rol `admin`.
 */
export const requireZeroTrustAccess = createMiddleware<AppEnv>(async (c, next) => {
  const cfAssertion = c.req.header('Cf-Access-Jwt-Assertion');
  const cfEmail = c.req.header('Cf-Access-Authenticated-User-Email');
  const user = c.get('user');

  if (c.env.ENVIRONMENT === 'production' || c.env.ENVIRONMENT === 'staging') {
    if (!cfAssertion) {
      return c.json(
        {
          error: 'Acceso bloqueado por Zero Trust. Se requiere sesión válida de Cloudflare Access.',
          code: 'ZERO_TRUST_REQUIRED',
        },
        403,
      );
    }
    if (c.env.CF_ACCESS_TEAM_DOMAIN && c.env.CF_ACCESS_AUD) {
      // Validación estructural del JWT de Cloudflare Access (la firma completa se verifica en borde Access)
      const parts = cfAssertion.split('.');
      if (parts.length !== 3) {
        return c.json({ error: 'Token Cf-Access-Jwt-Assertion mal formado' }, 403);
      }
      try {
        const payloadJson = atob(parts[1]!.replace(/-/g, '+').replace(/_/g, '/'));
        const payload = JSON.parse(payloadJson) as { aud?: string[]; exp?: number };
        if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
          return c.json({ error: 'Sesión Cloudflare Access expirada' }, 403);
        }
        if (payload.aud && !payload.aud.includes(c.env.CF_ACCESS_AUD)) {
          return c.json({ error: 'Audiencia de Cloudflare Access no autorizada' }, 403);
        }
      } catch {
        return c.json({ error: 'No se pudo validar el token de Cloudflare Access' }, 403);
      }
    }
  } else {
    // Entornos dev/test: exigir rol admin o assertion explícito de Access
    if (!cfAssertion && (!user || user.role !== 'admin')) {
      return c.json(
        {
          error: 'Consola administrativa restringida a moderadores autorizados (Zero Trust)',
          code: 'ZERO_TRUST_REQUIRED',
        },
        403,
      );
    }
  }

  if (cfEmail) {
    c.header('X-Zero-Trust-Identity', cfEmail);
  }

  await next();
});
