# Fase 5: Pruebas y Aseguramiento de Calidad (QA) — AnunciaEdge

**Proyecto:** AnunciaEdge (Stack 100% Cloudflare)  
**Herramientas principales:** Vitest + `@cloudflare/vitest-pool-workers`, `wrangler dev` (emulación local de bindings) y pruebas de carga/seguridad perimetral

---

## 1. Estrategia de Pruebas en Capas

| Nivel de prueba | Qué valida | Entorno / Herramienta |
| :--- | :--- | :--- |
| **Pruebas unitarias** | Validadores de entrada, normalización de distritos, cálculo de CTR y lógica de permisos. | Vitest en runtime Workers |
| **Pruebas de integración de bindings** | Consultas SQL en D1, subida/lectura en R2, sesiones WebSocket en Durable Objects y consumo de Queues. | `@cloudflare/vitest-pool-workers` + Miniflare local |
| **Pruebas de IA y búsqueda semántica** | Calidad del emparejamiento Oferta↔Demanda (ej. *"arreglar PC"* ↔ *"reparación de laptops"*) y rechazo de spam. | Dataset de prueba en español (Ayacucho) contra [Workers AI](https://developers.cloudflare.com/workers-ai/) y [Vectorize](https://developers.cloudflare.com/vectorize/) |
| **Pruebas de resiliencia (Workflows)** | Reintentos ante fallos simulados de webhooks y correcta expiración de campañas tras `step.sleep`. | Instancias de prueba de [Cloudflare Workflows](https://www.cloudflare.com/solutions/workflows/) |
| **Pruebas de rendimiento y seguridad** | Latencia p95 en redes móviles 4G, bloqueo de bots (Turnstile), límites de tasa (429) y aislamiento Zero Trust. | Staging en Cloudflare (`workers.dev`) |

## 2. Matriz de Casos de Prueba Críticos

| ID | Trazabilidad | Escenario de prueba | Resultado esperado |
| :--- | :---: | :--- | :--- |
| **CP-01** | RF-01 / RNF-04 | Envío de registro sin token válido de Turnstile. | HTTP `403 Forbidden`; no se escribe en D1. |
| **CP-02** | RF-02 / RF-03 | Publicación de oferta con 3 fotos JPG en Huamanga. | Objetos creados en R2, registro `pending` en D1 y mensaje enviado a Queues. |
| **CP-03** | RF-04 / RNF-02 | Publicación con texto fraudulento o spam repetitivo. | Consumidor IA marca estado `rejected` y escala alerta al panel admin. |
| **CP-04** | RF-05 / RF-06 | Cliente publica *"Busco cuarto cerca a UNSCH"* existiendo oferta *"Minidepa amoblado Jesús Nazareno"*. | Vectorize retorna coincidencia superior al umbral configurado y dispara notificación. |
| **CP-05** | RF-07 / RNF-05 | Dos usuarios envían 20 mensajes concurrentes en la sala de un anuncio y reconectan. | Durable Object conserva orden exacto e historial completo en SQLite embebido. |
| **CP-06** | RF-09 / RNF-02 | Campaña destacada de 3 días tras pago confirmado. | Workflow activa `is_featured = 1` y revierte a `0` automáticamente al vencer el plazo. |
| **CP-07** | RF-10 / RNF-01 | 500 impresiones y 50 clics simultáneos sobre avisos destacados. | Analytics Engine registra eventos sin elevar la latencia de lectura de D1 sobre 150 ms. |
| **CP-08** | RNF-06 | Exceso de peticiones al endpoint `/api/ai/enhance` desde una misma IP. | Rate Limiting devuelve HTTP `429 Too Many Requests` protegiendo la cuota de IA. |

## 3. Criterios de Salida a Producción (Definition of Done)

- 100% de casos críticos (`CP-01` a `CP-08`) aprobados sin defectos bloqueantes.
- Cero escrituras de estado financiero o contadores críticos sobre **Workers KV**.
- Verificación de WebSocket Hibernation activa en `AdChatRoom` y límites configurados en todas las rutas de **Workers AI**.
- Migraciones de **D1** probadas en base de datos *staging* antes de aplicar a producción.
