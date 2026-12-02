# Fase 4: Implementación en el Stack Cloudflare — AnunciaEdge

**Proyecto:** AnunciaEdge  
**Runtime:** TypeScript en [Cloudflare Workers](https://developers.cloudflare.com/workers/) (framework Hono) + PWA en [Cloudflare Pages](https://developers.cloudflare.com/pages/functions/bindings/)

---

## 1. Estructura del Monorepo

```text
anunciaedge/
├── apps/
│   ├── web/                    # PWA móvil-first (Cloudflare Pages)
│   └── api/                    # API Gateway y consumidores (Cloudflare Workers)
│       ├── src/
│       │   ├── index.ts        # Router principal Hono + Middleware Turnstile/JWT
│       │   ├── routes/         # ads.ts, search.ts, chat.ts, campaigns.ts, analytics.ts
│       │   ├── durable/        # AdChatRoom.ts (WebSockets + SQLite Hibernation)
│       │   ├── queues/         # adModerationConsumer.ts (Workers AI + Vectorize)
│       │   └── workflows/      # CampaignLifecycleWorkflow.ts
│       ├── migrations/         # Migraciones SQL para Cloudflare D1
│       └── wrangler.toml       # Infraestructura como código (Bindings)
└── package.json
```

## 2. Infraestructura como Código (`wrangler.toml`)

```toml
name = "anunciaedge-api"
main = "src/index.ts"
compatibility_date = "2026-11-01"

[[d1_databases]]
binding = "DB"
database_name = "anunciaedge-db"

[[r2_buckets]]
binding = "MEDIA_BUCKET"
bucket_name = "anunciaedge-media"

[[kv_namespaces]]
binding = "CATALOG_KV"

[[vectorize]]
binding = "AD_VECTORS"
index_name = "anunciaedge-embeddings"

[ai]
binding = "AI"

[[durable_objects.bindings]]
name = "CHAT_ROOM"
class_name = "AdChatRoom"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["AdChatRoom"]

[[queues.producers]]
binding = "AD_EVENTS_QUEUE"
queue = "ad-events"

[[queues.consumers]]
queue = "ad-events"
max_batch_size = 10
max_retries = 3

[[workflows]]
name = "campaign-lifecycle"
binding = "CAMPAIGN_WORKFLOW"
class_name = "CampaignLifecycleWorkflow"

[[analytics_engine_datasets]]
binding = "AD_METRICS"
```

## 3. Contratos de API (REST y WebSockets)

| Método / Protocolo | Endpoint | Propósito | Bindings utilizados |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Registro de usuario con validación Turnstile | `DB` (D1) |
| `GET` | `/api/ads` | Listado filtrado por tipo, categoría y distrito | `CATALOG_KV`, `DB`, `AD_METRICS` |
| `POST` | `/api/ads` | Crea oferta/solicitud y encola moderación + vectorización | `DB`, `MEDIA_BUCKET`, `AD_EVENTS_QUEUE` |
| `GET` | `/api/search/semantic` | Búsqueda por intención y cruce Oferta↔Demanda | `AI`, `AD_VECTORS`, `DB` |
| `POST` | `/api/ai/enhance` | Mejora redacción publicitaria con [Workers AI](https://developers.cloudflare.com/workers-ai/) | `AI` |
| `GET (WSS)` | `/api/chat/:adId/ws` | Upgrade WebSocket a la sala aislada del anuncio | `CHAT_ROOM` (Durable Objects) |
| `POST` | `/api/campaigns` | Inicia campaña destacada duradera | `DB`, `CAMPAIGN_WORKFLOW` |
| `GET` | `/api/analytics/:adId` | Consulta impresiones, clics y CTR del anuncio | `AD_METRICS` (Analytics Engine) |

## 4. Flujo de Implementación Clave

1. **Publicación no bloqueante:** `POST /api/ads` sube fotos a `MEDIA_BUCKET` (R2), inserta el registro en `DB` (D1) con estado `pending`, publica `{ adId, type, text, district }` en `AD_EVENTS_QUEUE` y responde `201 Created` de inmediato.
2. **Consumidor de IA (`adModerationConsumer`):** Lee lotes de la cola, evalúa políticas con `env.AI.run(...)`, genera el vector semántico, lo inserta en `AD_VECTORS` (Vectorize), consulta vecinos del tipo opuesto (`offer` vs `need`) en la misma zona y actualiza el aviso a `active` en D1.
3. **Ciclo de campaña (`CampaignLifecycleWorkflow`):** Espera la confirmación del webhook de pago, activa `is_featured = 1` en D1, invalida la caché de destacados en KV, duerme hasta el día de vencimiento mediante `step.sleep(...)` y desactiva la promoción automáticamente al expirar ([Cloudflare Workflows](https://www.cloudflare.com/solutions/workflows/)).
4. **Salas de chat hibernables (`AdChatRoom`):** Usa la API de hibernación de WebSockets en [Durable Objects](https://developers.cloudflare.com/durable-objects/) y guarda el historial en `this.ctx.storage.sql` para mantener latencia mínima y costo controlado.
