import { Hono } from 'hono';
import { loginSchema, registerSchema, updateProfileSchema, type UserDTO } from '@anunciaedge/shared';
import type { AppEnv } from '../env.js';
import { hashPassword, verifyPassword } from '../services/crypto.js';
import { issueJwt, requireAuth } from '../middleware/auth.js';
import { verifyTurnstileToken } from '../middleware/turnstile.js';
import { rateLimit } from '../middleware/rateLimit.js';

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: 'client' | 'mype' | 'admin';
  district: UserDTO['district'];
  created_at: string;
}

function toUserDTO(row: Omit<UserRow, 'password_hash'>): UserDTO {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    district: row.district,
    createdAt: row.created_at,
  };
}

export const authRoutes = new Hono<AppEnv>();

authRoutes.post(
  '/register',
  rateLimit({ scope: 'auth:register', limit: 20, windowSeconds: 60 }),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      // CP-01: si falta el token de Turnstile, responder 403 Forbidden sin escribir en D1
      const missingTurnstile = parsed.error.issues.some((i) => i.path.includes('turnstileToken'));
      if (missingTurnstile) {
        return c.json(
          { error: 'Verificación anti-bot Turnstile requerida', code: 'TURNSTILE_FAILED' },
          403,
        );
      }
      return c.json({ error: 'Datos de registro inválidos', details: parsed.error.flatten() }, 400);
    }

    const { name, email, password, role, district, turnstileToken } = parsed.data;
    const remoteIp = c.req.header('CF-Connecting-IP');

    const turnstile = await verifyTurnstileToken(turnstileToken, remoteIp, c.env);
    if (!turnstile.success) {
      return c.json(
        {
          error: 'Validación Turnstile rechazada. Posible tráfico automatizado.',
          code: 'TURNSTILE_FAILED',
          errorCodes: turnstile.errorCodes,
        },
        403,
      );
    }

    const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?')
      .bind(email)
      .first<{ id: string }>();

    if (existing) {
      return c.json({ error: 'Ya existe una cuenta registrada con ese correo electrónico' }, 409);
    }

    const id = `usr-${crypto.randomUUID()}`;
    const passwordHash = await hashPassword(password);

    await c.env.DB.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, district)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, name, email, passwordHash, role, district)
      .run();

    const created = await c.env.DB.prepare(
      'SELECT id, name, email, password_hash, role, district, created_at FROM users WHERE id = ?',
    )
      .bind(id)
      .first<UserRow>();

    if (!created) {
      return c.json({ error: 'No se pudo recuperar el usuario recién registrado' }, 500);
    }

    const user = toUserDTO(created);
    const token = await issueJwt(
      { id: user.id, email: user.email, name: user.name, role: user.role, district: user.district },
      c.env,
    );

    return c.json({ user, token }, 201);
  },
);

authRoutes.post(
  '/login',
  rateLimit({ scope: 'auth:login', limit: 30, windowSeconds: 60 }),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Credenciales inválidas', details: parsed.error.flatten() }, 400);
    }

    const { email, password, turnstileToken } = parsed.data;
    if (c.env.ENVIRONMENT === 'production' && turnstileToken) {
      const turnstile = await verifyTurnstileToken(
        turnstileToken,
        c.req.header('CF-Connecting-IP'),
        c.env,
      );
      if (!turnstile.success) {
        return c.json({ error: 'Verificación Turnstile fallida' }, 403);
      }
    }

    const row = await c.env.DB.prepare(
      'SELECT id, name, email, password_hash, role, district, created_at FROM users WHERE email = ?',
    )
      .bind(email)
      .first<UserRow>();

    if (!row) {
      return c.json({ error: 'Correo o contraseña incorrectos' }, 401);
    }

    const valid = await verifyPassword(password, row.password_hash);
    if (!valid) {
      return c.json({ error: 'Correo o contraseña incorrectos' }, 401);
    }

    const user = toUserDTO(row);
    const token = await issueJwt(
      { id: user.id, email: user.email, name: user.name, role: user.role, district: user.district },
      c.env,
    );

    return c.json({ user, token });
  },
);

authRoutes.get('/me', requireAuth, async (c) => {
  const authUser = c.get('user')!;
  const row = await c.env.DB.prepare(
    'SELECT id, name, email, password_hash, role, district, created_at FROM users WHERE id = ?',
  )
    .bind(authUser.id)
    .first<UserRow>();

  if (!row) {
    return c.json({ error: 'Usuario no encontrado' }, 404);
  }

  return c.json({ user: toUserDTO(row) });
});

authRoutes.patch('/me', requireAuth, async (c) => {
  const parsed = updateProfileSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Revisa el nombre y el distrito de tu perfil.' }, 400);
  }

  const authUser = c.get('user')!;
  const { name, district } = parsed.data;
  const row = await c.env.DB.prepare(
    `UPDATE users SET name = ?, district = ? WHERE id = ?
     RETURNING id, name, email, role, district, created_at`,
  )
    .bind(name, district, authUser.id)
    .first<Omit<UserRow, 'password_hash'>>();

  if (!row) {
    return c.json({ error: 'Usuario no encontrado' }, 404);
  }

  const user = toUserDTO(row);
  const token = await issueJwt(
    { id: user.id, email: user.email, name: user.name, role: user.role, district: user.district },
    c.env,
  );
  return c.json({ user, token });
});
