# Fase 2: Especificación de Requisitos — AnunciaEdge

**Proyecto:** AnunciaEdge (Stack 100% Cloudflare) 
 
**Estándar de referencia:** ISO/IEC/IEEE 29148  

---

## 1. Requisitos Funcionales (RF)

| ID | Requisito Funcional | Prioridad | Servicios / Bindings Cloudflare |
| :--- | :--- | :---: | :--- |
| **RF-01** | **Registro y autenticación segura:** Permitir registro e inicio de sesión de anunciantes y clientes, validando contra bots antes de emitir sesiones JWT. | Alta | Pages, [Workers](https://developers.cloudflare.com/workers/), Turnstile, [D1](https://www.cloudflare.com/products/d1/) |
| **RF-02** | **Publicación bidireccional ("Ofrezco" y "Necesito"):** Crear, editar y pausar ofertas y solicitudes de demanda activa con precio/presupuesto en `S/`, categoría y distrito de Ayacucho. | Alta | Pages, [Workers](https://developers.cloudflare.com/workers/), [D1](https://www.cloudflare.com/products/d1/) |
| **RF-03** | **Gestión multimedia sin tarifas de salida:** Subir hasta 5 imágenes por anuncio, validando formato/tamaño y sirviéndolas desde el borde. | Alta | [Workers](https://developers.cloudflare.com/workers/), [R2](https://www.cloudflare.com/products/r2/) |
| **RF-04** | **Asistencia de redacción y moderación IA:** Optimizar títulos/descripciones y detectar spam o contenido prohibido de forma asíncrona antes de publicar. | Alta | Queues, [Workers AI](https://developers.cloudflare.com/workers-ai/), [D1](https://www.cloudflare.com/products/d1/) |
| **RF-05** | **Emparejamiento semántico (Match IA):** Generar *embeddings* por anuncio para cruzar automáticamente necesidades con ofertas compatibles por significado y distrito. | Alta | Queues, [Workers AI](https://developers.cloudflare.com/workers-ai/), [Vectorize](https://developers.cloudflare.com/vectorize/) |
| **RF-06** | **Búsqueda híbrida y filtros geográficos:** Filtrar por tipo (`Ofrezco`/`Necesito`), categoría, distrito de Ayacucho y consultas en lenguaje natural. | Alta | [Workers](https://developers.cloudflare.com/workers/), [Vectorize](https://developers.cloudflare.com/vectorize/), [D1](https://www.cloudflare.com/products/d1/), KV |
| **RF-07** | **Chat privado en tiempo real:** Abrir una sala WebSocket persistente por anuncio para negociar sin exponer el número telefónico personal. | Alta | [Durable Objects](https://developers.cloudflare.com/durable-objects/) (WS + SQLite) |
| **RF-08** | **Alertas instantáneas de coincidencias:** Notificar en vivo cuando el motor semántico encuentre un *match* relevante en la zona. | Media | Queues, [Durable Objects](https://developers.cloudflare.com/durable-objects/) |
| **RF-09** | **Ciclo de campañas destacadas:** Destacar avisos por 3, 7 o 15 días, gestionando activación tras pago, recordatorios y expiración automática. | Media | [Workflows](https://www.cloudflare.com/solutions/workflows/), [D1](https://www.cloudflare.com/products/d1/), KV |
| **RF-10** | **Panel de analítica y moderación:** Mostrar impresiones, clics, contactos y CTR por anuncio, más una consola administrativa protegida por Zero Trust. | Media | Analytics Engine, Access, [D1](https://www.cloudflare.com/products/d1/) |

## 2. Requisitos No Funcionales (RNF)

| ID | Atributo de Calidad | Especificación Medible | Mecanismo en Cloudflare |
| :--- | :--- | :--- | :--- |
| **RNF-01** | **Rendimiento** | Tiempo de respuesta p95 menor a 150 ms en lecturas de catálogo desde el borde. | Pages, [Workers](https://developers.cloudflare.com/workers/), KV, [R2](https://www.cloudflare.com/products/r2/) |
| **RNF-02** | **Resiliencia** | Procesos de IA y campañas con reintentos automáticos y sin bloquear la petición HTTP del usuario. | Queues y [Workflows](https://www.cloudflare.com/solutions/workflows/) |
| **RNF-03** | **Escalabilidad** | Escalamiento automático ante picos locales (*scale-to-zero*) sin servidores ociosos. | Plataforma serverless Cloudflare |
| **RNF-04** | **Seguridad** | TLS 1.3 obligatorio, mitigación DDoS/WAF, Rate Limiting por IP y panel admin bajo Zero Trust. | WAF, Turnstile, Rate Limiting, Access |
| **RNF-05** | **Consistencia** | Consistencia fuerte en pagos, campañas y chats; consistencia eventual únicamente en catálogos en caché. | [D1](https://www.cloudflare.com/products/d1/) y [Durable Objects](https://developers.cloudflare.com/durable-objects/) vs. KV |
| **RNF-06** | **Eficiencia de costos** | Egress cero en imágenes, WebSocket Hibernation activo y cuotas estrictas en rutas de IA. | [R2](https://www.cloudflare.com/products/r2/), DO Hibernation, Rate Limiting |
| **RNF-07** | **Observabilidad** | Logs estructurados, trazas por endpoint y definición IaC completa en `wrangler.toml`. | Workers Observability, Analytics Engine |

## 3. Historias de Usuario Clave (Criterios de Aceptación)

- **HU-01 (Publicar necesidad):** *Como cliente en Huamanga, quiero publicar lo que necesito con mi presupuesto aproximado para recibir alertas de negocios locales sin buscar en grupos de redes.*
  - **Criterio:** Al enviar el formulario, Turnstile valida el token, el aviso se guarda en D1 en menos de 300 ms, se encola en Queues y Vectorize devuelve coincidencias con similitud superior a 0.75.
- **HU-02 (Negociar con privacidad):** *Como anunciante MYPE, quiero chatear con interesados dentro de la app sin publicar mi número personal hasta acordar la entrega.*
  - **Criterio:** Al pulsar "Contactar", se abre una sala WebSocket en un Durable Object único por anuncio y los mensajes persisten en su SQLite embebido.
- **HU-03 (Medir campaña):** *Como dueño de negocio, quiero ver cuántas personas vieron e hicieron clic en mi aviso destacado para evaluar mi retorno.*
  - **Criterio:** Cada vista y clic escribe un punto de datos en Analytics Engine sin generar escrituras pesadas en D1, visible en el panel de métricas.

## 4. Restricciones Técnicas (100% Cloudflare)

- Toda comunicación interna entre el Worker y los servicios de datos/IA debe usar **bindings nativos** ([Storage Options](https://developers.cloudflare.com/workers/platform/storage-options/)).
- Prohibido almacenar saldos, contadores en vivo o estados de pago en **Workers KV**.
- El entorno local debe ser 100% emulable mediante `wrangler dev`.
