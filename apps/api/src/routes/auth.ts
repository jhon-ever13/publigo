import { Hono } from 'hono';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  googleAuthSchema,
  loginSchema,
  registerSchema,
  updateProfileSchema,
  type UserDTO,
} from '@anunciaedge/shared';
import type { AppEnv } from '../env.js';
import { hashPassword, verifyPassword } from '../services/crypto.js';
import { verifyGoogleIdToken } from '../services/googleAuth.js';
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
  avatar_key?: string;
  status?: 'active' | 'suspended';
  created_at: string;
}

interface UploadedAvatar {
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

function isUploadedAvatar(value: unknown): value is UploadedAvatar {
  return (
    typeof value === 'object' &&
    value !== null &&
    'arrayBuffer' in value &&
    typeof (value as UploadedAvatar).arrayBuffer === 'function' &&
    'size' in value &&
    typeof (value as UploadedAvatar).size === 'number'
  );
}

function getAvatarExt(mime: string): string {
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/png') return 'png';
  return 'jpg';
}

function toUserDTO(row: Omit<UserRow, 'password_hash'>): UserDTO {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    district: row.district,
    ...(row.avatar_key ? { avatarUrl: `/api/media/${encodeURIComponent(row.avatar_key)}` } : {}),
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
      'SELECT id, name, email, password_hash, role, district, avatar_key, created_at FROM users WHERE id = ?',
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
      'SELECT id, name, email, password_hash, role, district, avatar_key, status, created_at FROM users WHERE email = ?',
    )
      .bind(email)
      .first<UserRow>();

    if (!row) {
      return c.json({ error: 'Correo o contraseña incorrectos' }, 401);
    }

    if (row.status === 'suspended') {
      return c.json(
        { error: 'Tu cuenta fue bloqueada por administración. Contacta a soporte para más información.' },
        403,
      );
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

authRoutes.get('/providers', (c) => {
  const clientId = c.env.GOOGLE_CLIENT_ID?.trim() || '';
  const turnstileSiteKey = c.env.TURNSTILE_SITE_KEY?.trim() || '';
  return c.json({
    google: {
      enabled: Boolean(clientId),
      clientId: clientId || null,
    },
    turnstile: {
      siteKey: turnstileSiteKey || null,
    },
  });
});

authRoutes.post(
  '/google',
  rateLimit({ scope: 'auth:google', limit: 30, windowSeconds: 60 }),
  async (c) => {
    const clientId = c.env.GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      return c.json(
        {
          error:
            'El acceso con Google aún no está configurado en el servidor (falta GOOGLE_CLIENT_ID).',
          code: 'GOOGLE_NOT_CONFIGURED',
        },
        503,
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = googleAuthSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: 'Datos de autenticación con Google inválidos', details: parsed.error.flatten() },
        400,
      );
    }

    let profile;
    try {
      profile = await verifyGoogleIdToken(parsed.data.credential, clientId);
    } catch (err) {
      return c.json(
        {
          error:
            err instanceof Error
              ? err.message
              : 'No se pudo validar tu sesión con Google. Intenta nuevamente.',
          code: 'GOOGLE_TOKEN_INVALID',
        },
        401,
      );
    }

    const existing = await c.env.DB.prepare(
      'SELECT id, name, email, password_hash, role, district, avatar_key, status, created_at FROM users WHERE email = ?',
    )
      .bind(profile.email)
      .first<UserRow>();

    if (existing) {
      if (existing.status === 'suspended') {
        return c.json(
          {
            error:
              'Tu cuenta fue bloqueada por administración. Contacta a soporte para más información.',
          },
          403,
        );
      }

      const user = toUserDTO(existing);
      const token = await issueJwt(
        {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          district: user.district,
        },
        c.env,
      );
      return c.json({ user, token, isNewUser: false });
    }

    const id = `usr-${crypto.randomUUID()}`;
    const randomPassword = `${crypto.randomUUID()}-${crypto.randomUUID()}`;
    const passwordHash = await hashPassword(randomPassword);

    await c.env.DB.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, district)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, profile.name, profile.email, passwordHash, parsed.data.role, parsed.data.district)
      .run();

    const created = await c.env.DB.prepare(
      'SELECT id, name, email, password_hash, role, district, avatar_key, status, created_at FROM users WHERE id = ?',
    )
      .bind(id)
      .first<UserRow>();

    if (!created) {
      return c.json({ error: 'No se pudo recuperar el usuario recién registrado con Google' }, 500);
    }

    const user = toUserDTO(created);
    const token = await issueJwt(
      { id: user.id, email: user.email, name: user.name, role: user.role, district: user.district },
      c.env,
    );

    return c.json({ user, token, isNewUser: true }, 201);
  },
);

authRoutes.get('/me', requireAuth, async (c) => {
  const authUser = c.get('user')!;
  const row = await c.env.DB.prepare(
    'SELECT id, name, email, password_hash, role, district, avatar_key, created_at FROM users WHERE id = ?',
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
     RETURNING id, name, email, role, district, avatar_key, created_at`,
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

/**
 * POST /api/auth/me/avatar — Sube foto de perfil optimizada a Cloudflare R2 y guarda clave en D1.
 */
authRoutes.post(
  '/me/avatar',
  requireAuth,
  rateLimit({ scope: 'auth:avatar', limit: 15, windowSeconds: 60 }),
  async (c) => {
    const authUser = c.get('user')!;
    const contentType = c.req.header('Content-Type') ?? '';
    if (!contentType.includes('multipart/form-data')) {
      return c.json({ error: 'Envía la imagen como multipart/form-data en el campo avatar.' }, 400);
    }

    const formData = await c.req.formData();
    const rawFile: unknown = formData.get('avatar');
    if (!isUploadedAvatar(rawFile) || rawFile.size <= 0) {
      return c.json({ error: 'Selecciona una imagen válida para tu foto de perfil.' }, 400);
    }
    if (!ALLOWED_IMAGE_MIME_TYPES.includes(rawFile.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])) {
      return c.json({ error: `Formato no soportado (${rawFile.type}). Usa WebP, JPG o PNG.` }, 400);
    }
    if (rawFile.size > MAX_IMAGE_BYTES) {
      return c.json({ error: 'La foto de perfil no puede superar 2 MB.' }, 400);
    }

    const current = await c.env.DB.prepare('SELECT avatar_key FROM users WHERE id = ?')
      .bind(authUser.id)
      .first<{ avatar_key?: string }>();
    if (!current) {
      return c.json({ error: 'Usuario no encontrado' }, 404);
    }

    const ext = getAvatarExt(rawFile.type);
    const nextKey = `avatars/${authUser.id}/${crypto.randomUUID().slice(0, 12)}.${ext}`;
    const buffer = await rawFile.arrayBuffer();

    await c.env.MEDIA_BUCKET.put(nextKey, buffer, {
      httpMetadata: {
        contentType: rawFile.type,
        cacheControl: 'public, max-age=31536000, immutable',
      },
      customMetadata: { userId: authUser.id, kind: 'avatar' },
    });

    const updated = await c.env.DB.prepare(
      `UPDATE users SET avatar_key = ? WHERE id = ?
       RETURNING id, name, email, role, district, avatar_key, created_at`,
    )
      .bind(nextKey, authUser.id)
      .first<Omit<UserRow, 'password_hash'>>();

    if (current.avatar_key && current.avatar_key !== nextKey) {
      await c.env.MEDIA_BUCKET.delete(current.avatar_key).catch(() => undefined);
    }

    if (!updated) {
      return c.json({ error: 'No se pudo actualizar el avatar' }, 500);
    }

    return c.json({ user: toUserDTO(updated) });
  },
);

/**
 * DELETE /api/auth/me/avatar — Elimina la foto de perfil de Cloudflare R2 y limpia D1.
 */
authRoutes.delete('/me/avatar', requireAuth, async (c) => {
  const authUser = c.get('user')!;
  const current = await c.env.DB.prepare('SELECT avatar_key FROM users WHERE id = ?')
    .bind(authUser.id)
    .first<{ avatar_key?: string }>();

  if (!current) {
    return c.json({ error: 'Usuario no encontrado' }, 404);
  }

  const updated = await c.env.DB.prepare(
    `UPDATE users SET avatar_key = '' WHERE id = ?
     RETURNING id, name, email, role, district, avatar_key, created_at`,
  )
    .bind(authUser.id)
    .first<Omit<UserRow, 'password_hash'>>();

  if (current.avatar_key) {
    await c.env.MEDIA_BUCKET.delete(current.avatar_key).catch(() => undefined);
  }

  return c.json({ user: updated ? toUserDTO(updated) : null });
});
