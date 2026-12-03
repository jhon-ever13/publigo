# PubliGo · Avisos locales con vigencia programada

PubliGo permite publicar y encontrar avisos por categoría y distrito en Ayacucho, Perú. Cada aviso tiene un inicio y un fin. La API comprueba su aprobación y vigencia en cada consulta pública. Los paquetes conservan el nombre técnico AnunciaEdge. [Diagnóstico, avances y plan para el equipo](07_publigo_diagnostico_y_plan.md)

## Arquitectura 100% Cloudflare Developer Platform

| Capa | Servicio Cloudflare | Implementación en el repositorio |
| :--- | :--- | :--- |
| Frontend PWA | **Cloudflare Pages** | `apps/web` (React 19 + Vite + Tailwind + `vite-plugin-pwa`, compresión WebP en cliente) |
| API Gateway | **Cloudflare Workers** (Hono) | `apps/api/src/index.ts` |
| Base de Datos Relacional | **Cloudflare D1** (SQLite fuerte) | `apps/api/migrations/0001_initial.sql` (`users`, `ads`, `campaigns`, `ad_matches`, `moderation_logs`) |
| Vigencia de avisos | **D1 + Cron Trigger** | `apps/api/migrations/0004_ad_lifecycle.sql` y `apps/api/src/services/adLifecycle.ts` |
| Caché de búsqueda | **Workers KV** (`CATALOG_KV`) | `apps/api/src/services/cache.ts` reutiliza embeddings de consulta. D1 determina qué resultados están disponibles. |
| Multimedia Zero-Egress | **Cloudflare R2** (`MEDIA_BUCKET`) | `apps/api/src/routes/ads.ts` (`POST /api/ads`, `GET /api/media/*`) |
| Chat y Alertas en Vivo | **Durable Objects + SQLite** | `AdChatRoom` y `UserAlertHub` con **WebSocket Hibernation API** |
| Procesamiento Asíncrono | **Cloudflare Queues** | `apps/api/src/queues/adModerationConsumer.ts` (`ad-events` + DLQ) |
| Inteligencia Artificial | **Workers AI + Vectorize** | `apps/api/src/services/ai.ts` y `vectors.ts` (`@cf/meta/llama-3.1-8b-instruct` + `@cf/baai/bge-m3`) |
| Campañas Duraderas | **Cloudflare Workflows** | `apps/api/src/workflows/CampaignLifecycleWorkflow.ts` (3/7/15 días idempotente) |
| Telemetría y Analítica | **Analytics Engine** (`AD_METRICS`) | `apps/api/src/services/metrics.ts` (impresiones, clics, contactos, CTR) |
| Seguridad Perimetral | **Turnstile + Rate Limit + Zero Trust** | `apps/api/src/middleware/*` |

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

## Pruebas Automatizadas (QA `CP-01` a `CP-08`)

```bash
npm run typecheck
npm test
npm run build
```

## Aprovisionamiento y Despliegue en tu Cuenta de Cloudflare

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
npx wrangler secret put CLOUDFLARE_ACCOUNT_ID --env production
npx wrangler secret put CLOUDFLARE_API_TOKEN --env production

# 4. Aplicar migraciones D1 en producción y desplegar
npx wrangler d1 migrations apply anunciaedge-db --env production --remote
npx wrangler deploy --env production

# 5. Desplegar PWA en Cloudflare Pages
cd ../..
npm run build --workspace=@anunciaedge/web
npx wrangler pages deploy apps/web/dist --project-name anunciaedge-web
```

### Recuperación ante Desastres (D1 Time Travel)

```bash
npx wrangler d1 time-travel info anunciaedge-db --env production
npx wrangler d1 time-travel restore anunciaedge-db --env production --timestamp="2026-12-02T10:00:00Z"
```
