-- Foto de perfil de usuario almacenada en Cloudflare R2 (zero egress)
ALTER TABLE users ADD COLUMN avatar_key TEXT NOT NULL DEFAULT '';
