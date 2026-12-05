import { sign, verify } from 'hono/jwt';
import { createMiddleware } from 'hono/factory';
import type { AppEnv, AuthUser, Bindings } from '../env.js';
import type { UserRole } from '@anunciaedge/shared';

const DEFAULT_DEV_JWT_SECRET = 'anunciaedge-local-dev-jwt-secret-change-in-prod-32chars';

export function getJwtSecret(env: Bindings): string {
  if (env.JWT_SECRET && env.JWT_SECRET.length >= 16) {
    return env.JWT_SECRET;
  }
  if (env.ENVIRONMENT === 'production' || env.ENVIRONMENT === 'staging') {
    throw new Error('JWT_SECRET debe configurarse mediante wrangler secret put en producción');
  }
  return DEFAULT_DEV_JWT_SECRET;
}

export async function issueJwt(user: AuthUser, env: Bindings, ttlSeconds = 60 * 60 * 24 * 7): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      district: user.district,
      iat: now,
      exp: now + ttlSeconds,
    },
    getJwtSecret(env),
    'HS256',
  );
}

export async function verifyJwtToken(token: string, env: Bindings): Promise<AuthUser | null> {
  try {
    const payload = await verify(token, getJwtSecret(env), 'HS256');
    if (typeof payload.sub !== 'string' || typeof payload.email !== 'string') {
      return null;
    }
    return {
      id: payload.sub,
      email: payload.email,
      name: String(payload.name ?? ''),
      role: (payload.role as UserRole) ?? 'client',
      district: payload.district as AuthUser['district'],
    };
  } catch {
    return null;
  }
}

export function extractBearerToken(authHeader?: string | null, queryToken?: string | null): string | null {
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (queryToken && queryToken.trim().length > 0) {
    return queryToken.trim();
  }
  return null;
}

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const token = extractBearerToken(c.req.header('Authorization'), c.req.query('token'));
  if (!token) {
    return c.json({ error: 'Token de autenticación requerido' }, 401);
  }
  const user = await verifyJwtToken(token, c.env);
  if (!user) {
    return c.json({ error: 'Sesión inválida o expirada' }, 401);
  }
  const account = await c.env.DB.prepare('SELECT status FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ status?: string }>();
  if (!account) {
    return c.json({ error: 'Tu cuenta ya no existe' }, 401);
  }
  if (account.status === 'suspended') {
    return c.json({ error: 'Tu cuenta está bloqueada por administración' }, 403);
  }
  c.set('user', user);
  await next();
});

export const optionalAuth = createMiddleware<AppEnv>(async (c, next) => {
  const token = extractBearerToken(c.req.header('Authorization'));
  if (token) {
    const user = await verifyJwtToken(token, c.env);
    if (user) {
      c.set('user', user);
    }
  }
  await next();
});

export function requireRole(...roles: UserRole[]) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get('user');
    if (!user) {
      return c.json({ error: 'Autenticación requerida' }, 401);
    }
    if (!roles.includes(user.role)) {
      return c.json({ error: 'Permisos insuficientes para esta operación' }, 403);
    }
    await next();
  });
}
