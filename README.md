# PubliGo · Avisos y ofertas locales en Ayacucho

**Producción:** https://publigo.jhoncode.online

**PubliGo** permite publicar y encontrar **Avisos** (publicación inmediata) y **Ofertas** (con aprobación del administrador y alertas en tiempo real) por categoría y distrito en Ayacucho, Perú. Cada publicación cuenta con vigencia programada, ubicación en Google Maps, asistente de redacción con IA, chat privado 1-a-1 y portadas automáticas por categoría. Los paquetes internos conservan el identificador técnico `@anunciaedge/*`.

- [Arquitectura de Software — PubliGo](08_arquitectura_de_software_publigo.md)
- [Diagnóstico, avances y plan para el equipo](07_publigo_diagnostico_y_plan.md)

## Arquitectura 100 % Cloudflare Developer Platform

| Capa | Servicio Cloudflare | Implementación en el repositorio |
| :--- | :--- | :--- |
| **Frontend PWA** | **Cloudflare Workers Static Assets** | `apps/web` (React 19 + Vite + Tailwind v4 + `vite-plugin-pwa`, compresión WebP en cliente, portadas por defecto por categoría) |
| **API Gateway** | **Cloudflare Workers (Hono)** | `apps/api/src/index.ts` (rutas REST + alias anti-AdBlock `/api/listings`, `/api/promotions`, `/api/stats`) |
| **Base de Datos Relacional** | **Cloudflare D1** (SQLite) | `apps/api/migrations/0001`–`0008` (`users`, `ads`, vista `public_ads`, `campaigns`, `ad_matches`, `moderation_logs`, `market_orders`, `ad_lifecycle_events`, `ad_reports`, `chat_threads`) |
| **Vigencia de avisos** | **D1 + Cron Trigger** (`* * * * *`) | `apps/api/migrations/0004_ad_lifecycle.sql` y `apps/api/src/services/adLifecycle.ts` |
| **Caché de búsqueda** | **Workers KV** (`CATALOG_KV`) | `apps/api/src/services/cache.ts` reutiliza embeddings de consulta; D1 determina los resultados vigentes |
| **Multimedia Zero-Egress** | **Cloudflare R2** (`MEDIA_BUCKET`) | `apps/api/src/routes/ads.ts` (`POST /api/ads`, `GET /api/media/*`) y `auth.ts` (avatares en R2) |
| **Chat y Alertas en Vivo** | **Durable Objects + SQLite** | `AdChatRoom` (chat privado 1-a-1) y `UserAlertHub` (alertas de match y notificaciones al admin) con **WebSocket Hibernation API** |
| **Procesamiento Asíncrono** | **Cloudflare Queues** | `apps/api/src/queues/adModerationConsumer.ts` (`ad-events` + `ad-events-dlq`) |
| **Inteligencia Artificial** | **Workers AI + Vectorize** | `apps/api/src/services/ai.ts` y `vectors.ts` (`@cf/meta/llama-3.1-8b-instruct` + `@cf/baai/bge-m3`) |
| **Campañas Duraderas** | **Cloudflare Workflows** | `apps/api/src/workflows/CampaignLifecycleWorkflow.ts` (3/7/15 días idempotente) |
| **Telemetría y Analítica** | **Analytics Engine** (`AD_METRICS`, listo para activar) | `apps/api/src/services/metrics.ts` (impresiones, clics, contactos, CTR; con respaldo local en producción actual) |
| **Seguridad y Acceso** | **Turnstile + Rate Limit + Zero Trust + Google OAuth** | `apps/api/src/middleware/*` (JWT, Turnstile, Rate Limit, Cloudflare Access opcional) y `services/googleAuth.ts` (ID Token RS256 JWKS) |

---

## Ejecución 100% Local (`wrangler dev`)

```bash
# 1. Instalar dependencias del monorepo
npm install

# 2. Copiar secretos locales de desarrollo
copy apps\api\.dev.vars.example apps\api\.dev.vars

# 3. Aplicar migraciones D1 y cargar los datos de demostración en local
npm run db:migrate:local
npm run db:seed:local

# 4. Iniciar API Cloudflare Workers en http://127.0.0.1:8787
npm run dev:api

# 5. En otra terminal, iniciar PWA en http://localhost:5173
npm run dev:web
```

### Cuentas Demo Locales (tras `npm run db:seed:local`)

Todas usan la contraseña **`*************`**:

| Rol | Correo | Distrito |
| :--- | :--- | :--- |
| **Admin / Moderador** | `admin@anunciaedge.pe` | Huamanga |
| **Anunciante MYPE** | `soporte@tecniayacucho.pe` | Huamanga |
| **Anunciante MYPE** | `cuartos@nazareno.pe` | Jesús Nazareno |
| **Anunciante MYPE** | `pedidos@huamanguina.pe` | San Juan Bautista |
| **Cliente / UNSCH** | `camila@unsch.edu.pe` | Huamanga |

## Pruebas Automatizadas (QA `CP-01` a `CP-14`) y Carga (`k6`)

```bash
npm run typecheck
npm test
npm run build

# Prueba de carga con k6 contra producción (https://publigo.jhoncode.online)
k6 run tests/load/publigo.k6.js
```

## Aprovisionamiento y Despliegue en Cloudflare

```bash
# 1. Autenticarse con Wrangler
npx wrangler login

# 2. Crear recursos en Cloudflare (copiar los IDs resultantes en apps/api/wrangler.toml)
npx wrangler d1 create anunciaedge-db
npx wrangler kv namespace create CATALOG_KV
npx wrangler r2 bucket create anunciaedge-media
npx wrangler vectorize create anunciaedge-embeddings --dimensions=1024 --metric=cosine
npx wrangler queues create ad-events
npx wrangler queues create ad-events-dlq

# 3. Cargar secretos en producción
cd apps/api
npx wrangler secret put JWT_SECRET --env production
npx wrangler secret put TURNSTILE_SECRET_KEY --env production
npx wrangler secret put WEBHOOK_SECRET --env production

# 4. Compilar frontend PWA (se sirve como Workers Static Assets desde ../web/dist)
cd ../..
npm run build

# 5. Aplicar migraciones D1 en producción y desplegar Worker + PWA en https://publigo.jhoncode.online
cd apps/api
npx wrangler d1 migrations apply anunciaedge-db --env production --remote
npx wrangler deploy --env production
```

### Recuperación ante Desastres (D1 Time Travel)

```bash
npx wrangler d1 time-travel info anunciaedge-db --env production
npx wrangler d1 time-travel restore anunciaedge-db --env production --timestamp="2026-12-02T10:00:00Z"
```
