# Fase 3: Diseño y Arquitectura (Modelo C4) — AnunciaEdge

**Proyecto:** AnunciaEdge (Stack 100% Cloudflare)  
**Estilos arquitectónicos:** Edge-First Serverless, Event-Driven Architecture (EDA), Stateful Serverless y Persistencia Políglota

---

## 1. Arquitectura de Alto Nivel

El diseño ubica a [Cloudflare Workers](https://developers.cloudflare.com/workers/) como centro de composición conectado mediante *bindings* nativos a almacenamiento, tiempo real, colas e inferencia de IA.

```mermaid
flowchart TB
    subgraph L1["Capa 1: Acceso y Seguridad Perimetral"]
        PWA["App Web / PWA (Cloudflare Pages)"]
        SEC["WAF + Rate Limiting + Turnstile"]
    end
    subgraph L2["Capa 2: Cómputo y Tiempo Real"]
        API["API Gateway (Cloudflare Workers)"]
        DO["Chat y Alertas (Durable Objects + SQLite)"]
    end
    subgraph L3["Capa 3: Procesamiento Asíncrono e IA"]
        Q["Cloudflare Queues"]
        WF["Cloudflare Workflows"]
        AI["Workers AI + Vectorize"]
    end
    subgraph L4["Capa 4: Persistencia Políglota y Analítica"]
        D1[("Cloudflare D1")]
        R2[("Cloudflare R2")]
        KV[("Workers KV")]
        AE[("Analytics Engine")]
    end

    PWA --> SEC --> API
    API <--> DO
    API --> Q --> AI
    API --> WF
    API --> D1
    API --> R2
    API --> KV
    API --> AE
    AI --> D1
    WF --> D1
```

## 2. Modelo C4

### 2.1 Nivel 1: Contexto del Sistema

```mermaid
flowchart TB
    MYPE["Anunciante / MYPE [Persona]"] -->|"Publica ofertas y campañas [HTTPS]"| SYS["AnunciaEdge [Stack Cloudflare]"]
    CLI["Cliente / Buscador [Persona]"] -->|"Busca y publica necesidades [HTTPS]"| SYS
    MOD["Moderador [Persona]"] -->|"Audita contenido [Zero Trust]"| SYS
    SYS -->|"Webhooks de pago [HTTPS]"| PAY["Pasarela de Pagos Local"]
    SYS -->|"Alertas de match [API]"| NOTIF["Servicio Push / Email"]
```

### 2.2 Nivel 2: Contenedores

```mermaid
flowchart TB
    USR["Usuarios Ayacucho"] -->|"HTTPS"| PAGES["PWA [Cloudflare Pages]"]
    PAGES -->|"JSON / HTTPS"| WORKERS["API Gateway [Cloudflare Workers]"]
    WORKERS <-->|"WSS / RPC"| DO["Salas de Chat [Durable Objects]"]
    WORKERS -->|"Encola"| QUEUES["Cola de Eventos [Queues]"]
    QUEUES -->|"Consume"| AI["Match & Moderación [Workers AI + Vectorize]"]
    WORKERS -->|"Orquesta"| FLOWS["Ciclo Campaña [Workflows]"]
    WORKERS --> D1[("D1 SQL")]
    WORKERS --> R2[("R2 Media")]
    WORKERS --> KV[("KV Caché")]
    WORKERS --> AE[("Analytics Engine")]
```

### 2.3 Nivel 3: Componentes del API Gateway (Workers)

```mermaid
flowchart TB
    REQ["HTTPS / WSS"] --> MW["Middleware Seguridad [Turnstile + JWT + Rate Limit]"]
    MW --> PUB["Gestor de Publicaciones [D1 + R2 + KV]"]
    MW --> SRCH["Motor de Búsqueda y Match [Workers AI + Vectorize]"]
    MW --> CHAT["Enrutador de Chat [Durable Objects]"]
    MW --> EVT["Orquestador de Eventos [Queues + Workflows + AE]"]
```

## 3. Modelo de Datos Relacional (Cloudflare D1)

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT CHECK(role IN ('client', 'mype', 'admin')) DEFAULT 'client',
  district TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE ads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT CHECK(type IN ('offer', 'need')) NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  district TEXT NOT NULL,
  price_pen REAL NOT NULL,
  status TEXT CHECK(status IN ('pending', 'active', 'rejected', 'expired')) DEFAULT 'pending',
  is_featured INTEGER DEFAULT 0,
  media_keys TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  ad_id TEXT NOT NULL REFERENCES ads(id),
  workflow_instance_id TEXT,
  days_duration INTEGER NOT NULL,
  amount_pen REAL NOT NULL,
  payment_status TEXT CHECK(payment_status IN ('pending', 'paid', 'failed')) DEFAULT 'pending',
  starts_at TEXT,
  expires_at TEXT
);
```

## 4. Registros de Decisiones Arquitectónicas (ADRs)

| ADR | Decisión | Justificación | Consecuencia / Trade-off |
| :--- | :--- | :--- | :--- |
| **ADR-01** | Usar **Cloudflare D1 + R2 + KV** (Persistencia políglota) en lugar de una sola BD externa. | Elimina latencia entre nubes y garantiza *egress* cero para imágenes en R2 ([Storage Options](https://developers.cloudflare.com/workers/platform/storage-options/)). | Requiere respetar los límites de consistencia eventual de KV. |
| **ADR-02** | Implementar chat en vivo con **Durable Objects** en lugar de un servidor Node/Redis. | Cada anuncio tiene su propio actor con WebSockets y SQLite embebido sin operar clústeres ([Durable Objects](https://developers.cloudflare.com/durable-objects/)). | Debe habilitarse WebSocket Hibernation para optimizar duración facturada. |
| **ADR-03** | Desacoplar moderación y *embeddings* con **Queues + Workers AI + Vectorize**. | Mantiene tiempos de respuesta rápidos al publicar y reintenta fallos de inferencia automáticamente. | El aviso pasa brevemente por estado `pending` antes de quedar `active`. |
| **ADR-04** | Orquestar vigencia de campañas con **Cloudflare Workflows**. | Soporta procesos duraderos de días con estado persistente y reintentos sin cron jobs frágiles ([Workflows](https://www.cloudflare.com/solutions/workflows/)). | Cada paso del flujo debe diseñarse idempotente. |
