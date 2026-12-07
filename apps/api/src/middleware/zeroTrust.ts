import { createMiddleware } from 'hono/factory';
import { verifyWithJwks } from 'hono/jwt';
import type { AppEnv } from '../env.js';

export const requireZeroTrustAccess = createMiddleware<AppEnv>(async (c, next) => {
  const user = c.get('user');
  if (user?.role !== 'admin') {
    return c.json({ error: 'Se requiere una cuenta de moderación.', code: 'ZERO_TRUST_REQUIRED' }, 403);
  }
  if (c.env.ENVIRONMENT === 'staging' || c.env.ENVIRONMENT === 'production') {
    const domain = c.env.CF_ACCESS_TEAM_DOMAIN?.trim();
    const audience = c.env.CF_ACCESS_AUD?.trim();
    if (domain && audience) {
      const assertion = c.req.header('Cf-Access-Jwt-Assertion');
      if (!assertion) {
        return c.json({ error: 'Se requiere Cloudflare Access.', code: 'ZERO_TRUST_REQUIRED' }, 403);
      }
      try {
        const issuer = new URL(domain.includes('://') ? domain : 'https://' + domain);
        if (issuer.protocol !== 'https:') throw new Error('Emisor inválido');
        const claims = await verifyWithJwks(assertion, {
          jwks_uri: issuer.origin + '/cdn-cgi/access/certs',
          allowedAlgorithms: ['RS256'],
          verification: { iss: issuer.origin, aud: audience },
        });
        if (typeof claims.exp !== 'number' || typeof claims.email !== 'string' ||
            claims.email.toLowerCase() !== user.email.toLowerCase()) {
          throw new Error('Identidad incompleta');
        }
      } catch {
        return c.json({ error: 'Sesión de Cloudflare Access inválida.', code: 'ZERO_TRUST_REQUIRED' }, 403);
      }
    }
  }
  await next();
});
