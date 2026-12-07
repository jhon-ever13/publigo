# Arquitectura de Software — PubliGo

**Sistema:** PubliGo (Avisos y Ofertas locales en Ayacucho, Perú)  
**Producción:** https://publigo.jhoncode.online  
**Infraestructura:** 100 % Cloudflare Developer Platform  
**Última actualización:** Diciembre 2026

---

## 1. Visión General

**PubliGo** es una aplicación web progresiva (PWA) bidireccional para conectar **Avisos** (necesidades, convocatorias, empleos, comunicados, alquileres, urgencias) y **Ofertas** (productos, servicios y promociones de MYPES) en los distritos de Ayacucho, Perú.

La arquitectura sigue un enfoque **Edge-First / Serverless** donde tanto el frontend estático (SPA + PWA) como la API REST, los WebSockets en tiempo real, la base de datos SQL, el almacenamiento multimedia, la búsqueda semántica y la inteligencia artificial se ejecutan en la red global de **Cloudflare**.

### Principios arquitectónicos adoptados
- **Monorepo tipado de extremo a extremo:** contratos DTO y validaciones Zod compartidas entre frontend y backend (`@anunciaedge/shared`).
- **Cero servidores tradicionales:** un único Worker (`anunciaedge-api-prod`) sirve los assets estáticos de la PWA (`[assets]`) y procesa toda la API bajo `/api/*` (`run_worker_first = ["/api/*"]`).
- **Separación por responsabilidades:** rutas HTTP livianas en Hono, lógica de dominio en `services/`, estado en tiempo real en Durable Objects y tareas pesadas/asíncronas en Queues y Workflows.
- **Publicación ágil con control selectivo:** los **Avisos** se publican de inmediato; las **Ofertas** pasan por revisión/aprobación del administrador con notificaciones en tiempo real.

---

## 2. Estructura del Monorepo

```text
d:\publigo
├── packages/
│   └── shared/                     # Contratos TypeScript, constantes y esquemas Zod
│       └── src/
│           ├── constants.ts        # Distritos de Ayacucho, categorías, límites multimedia, Google Maps helpers
│           ├── schemas.ts          # Validaciones Zod (auth, googleAuth, ads, reports, AI, orders)
│           └── types.ts            # DTOs compartidos (AdDTO, UserDTO, MatchAlertDTO, ChatThreadDTO, etc.)
├── apps/
│   ├── api/                        # Backend Cloudflare Worker (Hono + D1 + R2 + KV + DO + AI + Queues)
│   │   ├── migrations/             # 8 migraciones SQL incrementales en D1 (0001 a 0008)
│   │   ├── seeds/                  # Datos semilla locales (cuentas demo y anuncios iniciales)
│   │   ├── src/
│   │   │   ├── index.ts            # Entrada principal Hono, CORS, Request-ID, cron y queue consumer
│   │   │   ├── env.ts              # Tipado estricto de Bindings y Variables de Cloudflare
│   │   │   ├── middleware/         # auth (JWT + suspensión), zeroTrust, turnstile, rateLimit
│   │   │   ├── routes/             # auth, ads, ai, chat, search, campaigns, analytics, orders, admin
│   │   │   ├── services/           # ai, googleAuth (RS256 JWKS), crypto, adLifecycle, vectors, metrics
│   │   │   ├── durable/            # AdChatRoom (chat 1-a-1) y UserAlertHub (alertas en tiempo real)
│   │   │   ├── queues/             # adModerationConsumer (moderación IA + embeddings + matches)
│   │   │   └── workflows/          # CampaignLifecycleWorkflow (vigencia de campañas destacadas)
│   │   ├── test/                   # Suite QA con Vitest + Cloudflare Workers Pool (CP-01..CP-14)
│   │   └── wrangler.toml           # Configuración de entornos (dev, staging, production) y dominio propio
│   └── web/                        # Frontend PWA (React 19 + TypeScript + Vite + Tailwind CSS v4)
│       ├── public/                 # logo.png oficial transparente, favicon.svg
│       └── src/
│           ├── App.tsx             # Contenedor principal, navegación, catálogo y WebSocket de alertas
│           ├── index.css           # Sistema de diseño, paleta claro/oscuro, tipografía Pacifico/Jakarta
│           ├── lib/                # api.ts (cliente HTTP + rutas anti-AdBlock), theme.ts, marketplace.ts
│           └── components/         # Modales, formularios, chat, perfil, portadas por defecto y panel Admin
└── 01..08_*.md                     # Documentación de ingeniería del proyecto
```

---

## 3. Diagrama de Arquitectura del Sistema

```mermaid
flowchart TB
    subgraph Client["Cliente Web / PWA (Navegador / Móvil)"]
        UI["React 19 + Vite + Tailwind v4<br/>Service Worker (Workbox)"]
        GIS["Google Identity Services<br/>(ID Token RS256)"]
        TS["Cloudflare Turnstile<br/>(Widget Anti-Bot)"]
    end

    subgraph Edge["Cloudflare Edge — publigo.jhoncode.online"]
        ASSETS["Workers Static Assets<br/>(apps/web/dist)"]
        WORKER["Cloudflare Worker (Hono API)<br/>CORS · Request-ID · Rate Limit · JWT"]
    end

    subgraph Realtime["Tiempo Real y Asincronía"]
        DO_CHAT["Durable Object: AdChatRoom<br/>(Chat privado 1-a-1 + SQLite)"]
        DO_ALERT["Durable Object: UserAlertHub<br/>(WebSocket Alertas + Admin)"]
        QUEUE["Cloudflare Queues<br/>(ad-events / ad-events-dlq)"]
        WF["Cloudflare Workflows<br/>(CampaignLifecycleWorkflow)"]
        CRON["Cron Trigger (* * * * *)<br/>(Ciclo de vida y vencimientos)"]
    end

    subgraph DataAI["Datos, Almacenamiento e IA"]
        D1[("Cloudflare D1 (SQLite)<br/>anunciaedge-db")]
        R2[("Cloudflare R2<br/>anunciaedge-media")]
        KV[("Cloudflare KV<br/>CATALOG_KV")]
        VEC[("Cloudflare Vectorize<br/>anunciaedge-embeddings")]
        AI["Cloudflare Workers AI<br/>Llama 3.1 8B + BGE Embeddings"]
    end

    EXT_G["Google JWKS<br/>(googleapis.com/oauth2/v3/certs)"]
    EXT_TS["Turnstile Siteverify API"]

    UI -->|"HTTPS"| ASSETS
    UI -->|"REST /api/* + WS"| WORKER
    GIS -.->|"ID Token"| UI
    TS -.->|"Turnstile Token"| UI

    WORKER --> D1
    WORKER --> R2
    WORKER --> KV
    WORKER --> AI
    WORKER --> DO_CHAT
    WORKER --> DO_ALERT
    WORKER --> QUEUE
    WORKER --> WF
    WORKER -->|"RS256 Verify"| EXT_G
    WORKER -->|"Token Verify"| EXT_TS

    QUEUE --> AI
    QUEUE --> VEC
    QUEUE --> D1
    QUEUE --> DO_ALERT
    CRON --> D1
    WF --> D1
```

---

## 4. Arquitectura por Capas

### 4.1. Capa de Presentación (`apps/web`)
Construida con **React 19**, **TypeScript**, **Vite 6**, **Tailwind CSS v4** y **vite-plugin-pwa**:

- **Identidad visual y temas:** tema claro y oscuro con transición circular (View Transitions API) en `lib/theme.ts`, logo oficial transparente (`public/logo.png`) y tipografía `Plus Jakarta Sans` + `Pacifico` para la marca **PubliGo**.
- **Resiliencia ante bloqueadores de anuncios (Anti-AdBlock):** `apps/web/src/lib/api.ts` consume rutas neutrales (`/api/listings`, `/api/promotions`, `/api/stats`) para evitar bloqueos `ERR_BLOCKED_BY_CLIENT` de extensiones como uBlock o Brave Shields.
- **Portadas por defecto (`DefaultAdCover.tsx`):** cuando un aviso u oferta no tiene foto subida, se renderiza automáticamente una portada temática según categoría y tipo (`Aviso` / `Oferta`) sin consumir espacio en R2.
- **Publicación asistida (`PublishModal.tsx`):**
  - Asistente **"Mejorar con la IA"** (`POST /api/ai/draft` y `POST /api/ai/enhance`) con dictado por voz en español (`es-PE`, Web Speech API).
  - Por defecto genera **Avisos** (`need`) con selector rápido **Aviso ↔ Oferta** al final del formulario y en la vista previa.
  - Selector de ubicación (`LocationPicker.tsx`) con GPS del navegador y validación de enlaces oficiales de Google Maps.
- **Control de invitados:** usuarios sin sesión pueden explorar el catálogo, pero al intentar chatear, abrir WhatsApp, guardar favoritos o reportar se les solicita iniciar sesión.
- **Panel de Administración (`AdminDrawer.tsx`, `AdminAccounts.tsx`, `AdminReports.tsx`):** resumen operativo, gestión completa de cuentas (inspeccionar actividad, suspender, reactivar, eliminar), moderación de ofertas pendientes con badge contador y resolución de reportes reales en D1.

### 4.2. Capa de API en el Borde (`apps/api`)
Framework **Hono** ejecutándose sobre el runtime `workerd` de Cloudflare Workers:

| Módulo / Ruta | Alias Anti-AdBlock | Responsabilidad principal |
| :--- | :--- | :--- |
| `/api/health` | — | Estado del Worker (`publigo-api`), bindings activos y modo IA |
| `/api/auth/*` | — | Registro, login, `GET /providers`, `POST /google` (OAuth RS256), perfil `/me` y avatar en R2 |
| `/api/ads/*` | `/api/listings/*` | CRUD de avisos/ofertas, ciclo de vida, pausar/renovar, ubicación Maps y reportes |
| `/api/media/*` | — | Servicio seguro de imágenes R2 (`avatars/*` con caché inmutable; `ads/*` con control de visibilidad) |
| `/api/ai/*` | — | `POST /draft` (borrador estructurado) y `POST /enhance` (mejora de redacción), protegidos con JWT + Rate Limit |
| `/api/search/semantic` | — | Búsqueda semántica por embeddings en Vectorize con respaldo SQL |
| `/api/chat/*` y `/api/alerts/*` | — | WebSockets hacia `AdChatRoom` (salas privadas 1-a-1) y `UserAlertHub`, más bandeja `GET /api/chat/threads` |
| `/api/campaigns/*` | `/api/promotions/*` | Creación y activación de campañas destacadas con Cloudflare Workflows |
| `/api/analytics/*` | `/api/stats/*` | Registro de impresiones, clics, contactos y métricas CTR |
| `/api/orders/*` | — | Gestión de pedidos/cierre de ventas (`market_orders`) |
| `/api/admin/*` | — | Consola administrativa protegida por rol `admin` (y Cloudflare Access cuando está configurado) |

### 4.3. Capa de Datos y Almacenamiento

#### Base de datos relacional — Cloudflare D1 (`anunciaedge-db`)
Esquema versionado mediante **8 migraciones SQL** (`apps/api/migrations/0001`–`0008`):

| Tabla / Vista | Propósito |
| :--- | :--- |
| `users` | Cuentas (`client`, `mype`, `admin`), hash `PBKDF2-SHA256`, distrito, `avatar_key`, `status` (`active`/`suspended`) |
| `ads` | Avisos (`need`) y Ofertas (`offer`), vigencia (`starts_at`, `expires_at`), `moderation_status`, `revision`, `media_keys`, coordenadas y enlace Google Maps |
| `public_ads` *(Vista)* | Filtra automáticamente publicaciones aprobadas, activas, no vencidas y no cerradas por el dueño |
| `ad_lifecycle_events` | Auditoría automática mediante triggers SQL de creación, edición, aprobación, cierre y vencimiento |
| `moderation_logs` | Historial de decisiones automáticas de IA y revisiones manuales del administrador |
| `ad_matches` | Cruces semánticos Oferta ↔ Aviso por similitud vectorial |
| `campaigns` | Órdenes y vigencia de campañas destacadas vinculadas a Workflows |
| `market_orders` | Pedidos y confirmación de cierre/venta entre usuarios |
| `ad_reports` | Denuncias de avisos con resolución administrativa (`dismiss` / `reject_ad`) |
| `chat_threads` | Índice de conversaciones privadas 1-a-1 entre dueño del aviso e interesado |

#### Almacenamiento de objetos y caché
- **Cloudflare R2 (`anunciaedge-media`):** almacena imágenes de avisos (`ads/{adId}/*`, hasta 5 fotos, máx. 2 MB, JPG/PNG/WebP) y avatares de usuario (`avatars/{userId}/*`).
- **Cloudflare KV (`CATALOG_KV`):** soporte de rate limiting distribuido y caché de consultas.
- **Cloudflare Vectorize (`anunciaedge-embeddings`):** índice vectorial para búsqueda semántica y emparejamiento automático entre avisos y ofertas.

### 4.4. Tiempo Real, Colas y Automatización
- **Chat Privado 1-a-1 (`AdChatRoom` Durable Object):** cada conversación se aísla en una sala `ad:{adId}:u:{buyerId}` con SQLite embebido. Solo el dueño del aviso y ese interesado específico pueden conectarse (terceros reciben `403 Forbidden`).
- **Notificaciones en Tiempo Real (`UserAlertHub` Durable Object):** mantiene WebSockets con Hibernation API por usuario (`user:{userId}`), entregando al instante:
  - Coincidencias semánticas (`match_found`) a usuarios.
  - Alertas de nuevas ofertas por aprobar (`admin_pending_offer`) y nuevos avisos (`admin_new_ad`) a todos los administradores activos.
- **Cola de Eventos (`ad-events` + `ad-events-dlq`):** desacopla la publicación del procesamiento de IA (moderación anti-spam, generación de embeddings y emparejamiento semántico).
- **Workflows y Cron (`* * * * *`):** gestionan la expiración automática de anuncios vencidos y el ciclo de vida de campañas destacadas.

---

## 5. Flujos Principales

### 5.1. Publicación de Aviso vs. Oferta y Notificación al Administrador

```mermaid
sequenceDiagram
    actor U as Usuario (PWA)
    participant API as Worker (/api/listings)
    participant D1 as Cloudflare D1
    participant Q as Queue (ad-events)
    participant HUB as UserAlertHub (DO)
    actor ADM as Administrador

    U->>API: POST /api/listings (type, datos, fotos, Turnstile)
    alt type === "need" (Aviso)
        API->>D1: INSERT ads (status='active', moderation_status='approved')
        API->>Q: Encola vectorización y match semántico
        API->>HUB: Notifica admin_new_ad (tiempo real)
        HUB-->>ADM: Toast + Campana ("Publicado")
        API-->>U: 201 "¡Tu aviso ya está publicado y visible en PubliGo!"
    else type === "offer" (Oferta)
        API->>D1: INSERT ads (status='pending', moderation_status='pending')
        API->>Q: Encola revisión anti-spam IA (mantiene pendiente si es válida)
        API->>HUB: Notifica admin_pending_offer (tiempo real)
        HUB-->>ADM: Toast + Badge en Moderación ("Por aprobar")
        API-->>U: 201 "Oferta recibida. Pendiente de aprobación."
        ADM->>API: POST /api/admin/moderation/:adId (approve | reject)
        API->>D1: Actualiza status='active' o 'rejected'
    end
```

### 5.2. Autenticación con Google OAuth 2.0 (ID Token RS256)

```mermaid
sequenceDiagram
    actor U as Usuario
    participant PWA as AuthModal + GoogleSignInButton
    participant G as Google Identity Services
    participant API as Worker (/api/auth/google)
    participant JWKS as Google JWKS
    participant D1 as Cloudflare D1

    PWA->>API: GET /api/auth/providers
    API-->>PWA: { google: { enabled, clientId }, turnstile: { siteKey } }
    U->>G: Selecciona cuenta de Google
    G-->>PWA: ID Token JWT (RS256)
    PWA->>API: POST /api/auth/google { credential, role, district }
    API->>JWKS: Obtiene llaves públicas (cacheadas)
    API->>API: Verifica firma RS256, iss, aud, exp y email_verified (Web Crypto)
    API->>D1: Busca usuario por email (verifica que no esté suspendido) o crea cuenta nueva
    API-->>PWA: { user, token (JWT PubliGo), isNewUser }
```

---

## 6. Seguridad

- **Contraseñas:** derivadas con `PBKDF2-SHA256` (100,000 iteraciones y salt aleatorio por usuario) usando Web Crypto API.
- **Sesiones:** tokens JWT `HS256` firmados con `JWT_SECRET`; cada petición autenticada verifica en D1 que la cuenta no haya sido suspendida ni eliminada.
- **Protección Anti-Bot:** Cloudflare Turnstile configurado dinámicamente desde `/api/auth/providers` (clave real en producción y modo prueba en desarrollo local), exigido en registro y creación de publicaciones.
- **Control de Abuso:** Rate Limiting distribuido por usuario/IP en endpoints sensibles (`auth`, `ai:draft` y `ai:enhance` limitados a 5 req/min).
- **Administración:** todas las rutas `/api/admin/*` exigen rol `admin` en JWT y soportan verificación adicional de **Cloudflare Access (Zero Trust JWKS)** cuando `CF_ACCESS_TEAM_DOMAIN` y `CF_ACCESS_AUD` están definidos.
- **Gestión de Secretos:** `.dev.vars` y `.env` excluidos en `.gitignore`; secretos productivos gestionados mediante Cloudflare Secrets (`wrangler secret put`).

---

## 7. Entornos, Despliegue y Calidad (QA)

### Entornos configurados (`apps/api/wrangler.toml`)
- **Local (`dev`):** Vite (`:5173`) con proxy a Wrangler (`:8787`), D1/R2/KV/DO simulados localmente con Miniflare y `AI_MODE` configurable (`local_fallback` o `cloudflare`).
- **Staging (`--env staging`):** bindings aislados para pruebas previas.
- **Producción (`--env production`):** desplegado en el dominio personalizado **`https://publigo.jhoncode.online`** con `AI_MODE = "cloudflare"`, D1 remoto, R2 remoto, Vectorize, Queues, Workflows y Cron activos.

### Validación automatizada (`apps/api/test/anunciaedge.qa.test.ts`)
La suite de pruebas de integración sobre el runtime real de Cloudflare Workers (`@cloudflare/vitest-pool-workers`) cubre los casos **CP-01 a CP-14**, incluyendo:
- Registro protegido por Turnstile (`CP-01`), subida multimedia a R2 (`CP-02`), moderación anti-spam (`CP-03`), emparejamiento semántico y alertas (`CP-04`), chat en tiempo real (`CP-05`), ciclo de vida de campañas (`CP-06`), rendimiento bajo carga (`CP-07`), rate limiting de IA (`CP-08`, `CP-10`), validación de Google Maps (`CP-09`), gestión de avatar R2 (`CP-11`), control total administrativo (`CP-12`), reportes D1 + aislamiento de chat privado 1-a-1 (`CP-13`) y verificación criptográfica `RS256` de Google OAuth (`CP-14`).
